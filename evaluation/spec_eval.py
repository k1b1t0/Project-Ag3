import os
try:
    from google import genai
except ImportError:
    genai = None
from config import SKILL_FILE
from schemas.models import Task, SpecEval

API_KEY = os.environ.get("GEMINI_API_KEY", "")

def evaluate_specification(task: Task) -> SpecEval:
    """
    Evaluates the clarity of the SKILL.md and project template.
    Returns scores.
    """
    skill_content = ""
    if os.path.exists(SKILL_FILE):
        with open(SKILL_FILE, "r") as f:
            skill_content = f.read()

    # If we wanted to use LLM Judge:
    goal_score = 0.8 # Placeholder
    constraint_score = 0.8 # Placeholder
    judge_notes = "Evaluated via dummy fallback."

    if API_KEY and genai:
        try:
            client = genai.Client(api_key=API_KEY)
            prompt = f"Evaluate this skill description:\n{skill_content}\nDoes it have a clear goal and constraints? Respond with yes or no and a short reason."
            response = client.models.generate_content(model='gemini-2.5-pro', contents=prompt)
            judge_notes = response.text.strip()
            goal_score = 1.0 if "yes" in judge_notes.lower() else 0.5
            constraint_score = goal_score
        except Exception as e:
            judge_notes = f"LLM error: {e}"

    return SpecEval(
        observable="SKILL.md",
        goal_clarity_score=goal_score,
        constraint_coverage=constraint_score,
        judge_notes=judge_notes,
        score=(goal_score + constraint_score) / 2.0
    )
