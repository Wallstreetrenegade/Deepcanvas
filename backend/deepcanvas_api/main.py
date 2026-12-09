from __future__ import annotations

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .auth import router as auth_router
from .features import router as features_router
from .agent import router as agent_router
from .schema import ensure_schema

app = FastAPI(title="Deep Canvas API", version="0.1.0", docs_url=None, redoc_url=None)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[],
    allow_credentials=False,
    allow_methods=["GET", "PUT", "POST", "PATCH", "DELETE"],
    allow_headers=["Authorization", "Content-Type", "If-Match"],
)
app.include_router(features_router, prefix="/api/v1")
app.include_router(auth_router, prefix="/api/v1")
app.include_router(agent_router, prefix="/api/v1")


@app.on_event("startup")
def startup() -> None:
    ensure_schema()


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok", "service": "deepcanvas-api"}


