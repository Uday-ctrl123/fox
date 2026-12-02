import base64
import hmac
import os
from contextlib import asynccontextmanager
from typing import List, Optional

import cv2
import numpy as np
from deepface import DeepFace
from fastapi import Depends, FastAPI, Header, HTTPException
from pydantic import BaseModel, Field

FACE_SERVICE_KEY = os.environ.get("FACE_SERVICE_KEY", "")
DEFAULT_DETECTOR = os.environ.get("FACE_DETECTOR_BACKEND", "retinaface")
FALLBACK_DETECTOR = os.environ.get("FACE_DETECTOR_FALLBACK", "opencv")
DISTANCE_THRESHOLD = float(os.environ.get("FACE_DISTANCE_THRESHOLD", "0.68"))
MAX_IMAGE_BYTES = 350 * 1024  # slightly above 300 KB client cap


@asynccontextmanager
async def lifespan(_app: FastAPI):
    # Warm ArcFace model weights at startup so first request is fast
    try:
        DeepFace.build_model("ArcFace")
    except Exception as exc:
        print(f"Warning: ArcFace startup warmup deferred: {exc}")
    yield


app = FastAPI(
    title="Med-Bridge Face Recognition Service (Academic Prototype)",
    version="1.0.0",
    lifespan=lifespan,
)


def verify_service_key(x_face_service_key: Optional[str] = Header(default=None)) -> None:
    if not FACE_SERVICE_KEY:
        raise HTTPException(status_code=500, detail="FACE_SERVICE_KEY is not configured.")
    if not x_face_service_key or not hmac.compare_digest(x_face_service_key, FACE_SERVICE_KEY):
        raise HTTPException(status_code=401, detail="Unauthorized face-service request.")


class RepresentRequest(BaseModel):
    image_base64: str = Field(..., min_length=16)


class CandidateEmbedding(BaseModel):
    ref: str
    embedding: List[float]


class IdentifyRequest(BaseModel):
    image_base64: str = Field(..., min_length=16)
    candidates: List[CandidateEmbedding] = Field(default_factory=list)


class VerifyRequest(BaseModel):
    image_base64: str = Field(..., min_length=16)
    reference_embedding: List[float]


def decode_jpeg_base64(raw_b64: str) -> np.ndarray:
    payload = raw_b64.split(",", 1)[1] if "," in raw_b64 else raw_b64
    try:
        img_bytes = base64.b64decode(payload, validate=True)
    except Exception as exc:
        raise HTTPException(status_code=400, detail="Invalid base64 image payload.") from exc

    if len(img_bytes) == 0 or len(img_bytes) > MAX_IMAGE_BYTES:
        raise HTTPException(status_code=400, detail="Image size out of bounds (max 300 KB).")

    arr = np.frombuffer(img_bytes, dtype=np.uint8)
    bgr = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if bgr is None:
        raise HTTPException(status_code=400, detail="Unable to decode JPEG image.")
    return bgr


def l2_normalize(vec: List[float]) -> np.ndarray:
    arr = np.asarray(vec, dtype=np.float64)
    norm = np.linalg.norm(arr)
    return arr / norm if norm > 0 else arr


def cosine_distance(a: List[float], b: List[float]) -> float:
    va = l2_normalize(a)
    vb = l2_normalize(b)
    if va.shape != vb.shape or va.size == 0:
        return 2.0
    similarity = float(np.clip(np.dot(va, vb), -1.0, 1.0))
    return round(1.0 - similarity, 6)


def extract_single_live_face(bgr_img: np.ndarray):
    last_exc: Optional[Exception] = None
    for backend in (DEFAULT_DETECTOR, FALLBACK_DETECTOR):
        try:
            faces = DeepFace.extract_faces(
                img_path=bgr_img,
                detector_backend=backend,
                enforce_detection=True,
                anti_spoofing=True,
            )
            if len(faces) == 0:
                raise HTTPException(status_code=422, detail="No face detected in camera frame.")
            if len(faces) > 1:
                raise HTTPException(
                    status_code=422,
                    detail="Multiple faces detected. Ensure only one person is in view.",
                )
            face_info = faces[0]
            return face_info, backend
        except HTTPException:
            raise
        except ValueError as exc:
            msg = str(exc).lower()
            if "face could not be detected" in msg:
                raise HTTPException(
                    status_code=422, detail="No face detected in camera frame."
                ) from exc
            last_exc = exc
        except Exception as exc:
            last_exc = exc

    raise HTTPException(
        status_code=422,
        detail=f"Face detection failed across configured backends: {last_exc}",
    )


def extract_arcface_embedding(bgr_img: np.ndarray, backend: str) -> List[float]:
    reps = DeepFace.represent(
        img_path=bgr_img,
        model_name="ArcFace",
        detector_backend=backend,
        enforce_detection=True,
        align=True,
    )
    if not reps or len(reps) != 1:
        raise HTTPException(
            status_code=422,
            detail="Expected exactly one aligned face for ArcFace representation.",
        )
    vec = l2_normalize(reps[0]["embedding"])
    return [round(float(x), 6) for x in vec.tolist()]


@app.get("/health", dependencies=[Depends(verify_service_key)])
def health():
    return {
        "ok": True,
        "model": "ArcFace",
        "detector": DEFAULT_DETECTOR,
        "fallback_detector": FALLBACK_DETECTOR,
        "threshold": DISTANCE_THRESHOLD,
    }


@app.post("/represent", dependencies=[Depends(verify_service_key)])
def represent(req: RepresentRequest):
    bgr = decode_jpeg_base64(req.image_base64)
    face_info, backend = extract_single_live_face(bgr)

    is_real = bool(face_info.get("is_real", False))
    antispoof_score = float(face_info.get("antispoof_score", 0.0))
    face_confidence = float(face_info.get("confidence", 0.0))

    if not is_real:
        raise HTTPException(
            status_code=422,
            detail="Anti-spoofing rejected frame (possible photo or screen replay).",
        )

    embedding = extract_arcface_embedding(bgr, backend)
    return {
        "is_real": is_real,
        "antispoof_score": round(antispoof_score, 4),
        "face_confidence": round(face_confidence, 4),
        "embedding": embedding,
    }


@app.post("/identify", dependencies=[Depends(verify_service_key)])
def identify(req: IdentifyRequest):
    bgr = decode_jpeg_base64(req.image_base64)
    face_info, backend = extract_single_live_face(bgr)

    is_real = bool(face_info.get("is_real", False))
    antispoof_score = float(face_info.get("antispoof_score", 0.0))

    if not is_real:
        return {
            "is_real": False,
            "antispoof_score": round(antispoof_score, 4),
            "matches": [],
        }

    probe_embedding = extract_arcface_embedding(bgr, backend)
    scored = []
    for cand in req.candidates:
        dist = cosine_distance(probe_embedding, cand.embedding)
        scored.append({"ref": cand.ref, "distance": dist})

    scored.sort(key=lambda item: item["distance"])
    return {
        "is_real": True,
        "antispoof_score": round(antispoof_score, 4),
        "matches": scored[:3],
    }


@app.post("/verify", dependencies=[Depends(verify_service_key)])
def verify(req: VerifyRequest):
    bgr = decode_jpeg_base64(req.image_base64)
    face_info, backend = extract_single_live_face(bgr)

    is_real = bool(face_info.get("is_real", False))
    antispoof_score = float(face_info.get("antispoof_score", 0.0))

    if not is_real:
        return {
            "is_real": False,
            "antispoof_score": round(antispoof_score, 4),
            "distance": 2.0,
            "verified": False,
        }

    probe_embedding = extract_arcface_embedding(bgr, backend)
    dist = cosine_distance(probe_embedding, req.reference_embedding)
    return {
        "is_real": True,
        "antispoof_score": round(antispoof_score, 4),
        "distance": dist,
        "verified": dist <= DISTANCE_THRESHOLD,
    }
