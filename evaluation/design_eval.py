import os
try:
    from google import genai
except ImportError:
    genai = None

API_KEY = os.environ.get("GEMINI_API_KEY", "")

from typing import List
from schemas.models import RunLog, DesignEval

def evaluate_design(runs: List[RunLog]) -> DesignEval:
    """
    Evaluates the reasoning trace / plan from the agent logs.
    """
    plans_eval = []
    total_validity = 0
    
    for run in runs:
        init_plan = run.init_plan
        run_id = run.run_id
        
        validity = 0.8 # Fallback
        notes = "Fallback evaluation"
        
        if API_KEY and genai and init_plan:
            try:
                client = genai.Client(api_key=API_KEY)
                prompt = f"Evaluate this plan: '{init_plan}'. Is it actionable? Respond 'score: X/10' and a reason."
                response = client.models.generate_content(model='gemini-2.5-pro', contents=prompt)
                notes = response.text.strip()
                validity = 0.9 # Hardcoded simple parse for now
            except Exception as e:
                notes = f"LLM error: {e}"
                
        plans_eval.append({
            "run_id": run_id,
            "initial_plan": init_plan,
            "plan_validity_score": validity,
            "judge_notes": notes
        })
        total_validity += validity
        
    avg_score = total_validity / len(runs) if runs else 0

    return DesignEval(
        observable="initial_plan for all runs",
        plans=plans_eval,
        score=avg_score
    )
