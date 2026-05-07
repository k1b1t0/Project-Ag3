import json
import os
from config import EVAL_LOG_DIR
from typing import List
from schemas.models import Task, RunLog, SpecEval, DesignEval, ConnEval, ExecEval, FinalEval, EvaluationResult

def evaluate_task(task: Task, runs: List[RunLog], spec_eval: SpecEval, design_eval: DesignEval, conn_eval: ConnEval, exec_eval: ExecEval) -> EvaluationResult:
    """
    Aggregates all layer evaluations and computes the final score and error attribution.
    """
    # Weights from plan.md
    W_SPEC = 0.10
    W_DES = 0.10
    W_CONN = 0.10
    W_EXEC = 0.70
    
    overall_score = (
        spec_eval.score * W_SPEC +
        design_eval.score * W_DES +
        conn_eval.score * W_CONN +
        exec_eval.score * W_EXEC
    )
    
    attributed_failures = []
    
    for i, run in enumerate(runs):
        tests = run.test_results
        passed = all(t.passed for t in tests) if tests else False
        
        if not passed:
            error_type = run.error_type or "unknown"
            layer = "execution"
            
            # Simple rule-based attribution
            if any(tc.get("status") == "error" for tc in run.tool_calls):
                layer = "connecting"
            elif error_type == "syntax_error":
                layer = "execution"
                
            attributed_failures.append({
                "run_index": i + 1,
                "layer": layer,
                "reason": error_type,
                "detail": "Detailed errors in run log"
            })
            
    summary_attr = {
        "specification": sum(1 for f in attributed_failures if f["layer"] == "specification"),
        "design": sum(1 for f in attributed_failures if f["layer"] == "design"),
        "connecting": sum(1 for f in attributed_failures if f["layer"] == "connecting"),
        "execution": sum(1 for f in attributed_failures if f["layer"] == "execution"),
    }
    
    final_eval = FinalEval(
        task_id=task.task_id,
        question_id=task.question_id,
        failed_runs=len(attributed_failures),
        overall_score=overall_score,
        attributed_failures=attributed_failures,
        attribution_summary=summary_attr
    )
    
    evaluation_result = EvaluationResult(
        specification=spec_eval,
        design=design_eval,
        connecting=conn_eval,
        execution=exec_eval,
        evaluation=final_eval
    )
    
    eval_file = os.path.join(EVAL_LOG_DIR, f"{task.task_id}.json")
    with open(eval_file, "w") as f:
        f.write(evaluation_result.model_dump_json(indent=2))
        
    return evaluation_result
