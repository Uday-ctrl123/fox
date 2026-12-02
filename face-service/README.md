# Med-Bridge Face Recognition Service (Academic Prototype)

FastAPI + DeepFace (`ArcFace`) + MiniFASNet anti-spoofing microservice.
**Note:** Netlify cannot host Python/TensorFlow/PyTorch services; run locally with `uvicorn` for development or deploy this container to Render, Railway, or Hugging Face Spaces (Docker).

## Environment Variables

- `FACE_SERVICE_KEY` — shared secret required in the `X-Face-Service-Key` header (must match the Supabase Edge Function secret `FACE_SERVICE_KEY`).
- `FACE_DETECTOR_BACKEND` — default `retinaface` (falls back automatically to `opencv`).
- `FACE_DISTANCE_THRESHOLD` — default `0.68` (cosine distance).

## Local Run (Windows PowerShell)

```powershell
cd face-service
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
$env:FACE_SERVICE_KEY = "dev-local-face-secret"
uvicorn main:app --host 0.0.0.0 --port 8000
```

First run downloads ArcFace and MiniFASNet anti-spoofing weights into `~/.deepface/weights/`.
