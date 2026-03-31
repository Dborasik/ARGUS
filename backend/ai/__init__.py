"""
ai/__init__.py
──────────────
Central AI subsystem for ARGUS.

All AI features share one OpenAI-compatible client, one service class, and one
analysis queue. New features slot in without structural changes — see AGENTS.md
for the step-by-step guide.

Singletons exported:
  ai_service     — AIService: analyze_scene(), brief_camera()
  analysis_queue — AnalysisQueue: add(), start_workers(), stop_workers(), etc.
"""

from ai.service import ai_service
from ai.queue import analysis_queue

__all__ = ["ai_service", "analysis_queue"]
