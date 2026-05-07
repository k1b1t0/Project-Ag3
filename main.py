import json
import os
import time
from datetime import datetime, timezone

from data.loader import load_tasks
from agent.runner import run_agent_for_task
from evaluation.spec_eval import evaluate_specification
from evaluation.design_eval import evaluate_design
from evaluation.connection_eval import evaluate_connecting
from evaluation.execution_eval import evaluate_execution
from evaluation.evaluation_eval import evaluate_task
from schemas.models import RunLog, SummaryReport, SummaryAggregate, SummaryFailureAttribution
from evaluation.reporter import print_evaluation_report
from tqdm import tqdm
import requests
from config import RUNS_PER_TASK, RESULTS_DIR, MODEL_NAME, SKILL_PATH

def init_piston():
    piston_url = os.environ.get("PISTON_API_URL", "http://localhost:2000")
    print(f"Waiting for Piston API at {piston_url}...")
    
    # Wait for Piston to be ready
    while True:
        try:
            res = requests.get(f"{piston_url}/api/v2/runtimes", timeout=2)
            if res.status_code == 200:
                break
        except requests.exceptions.RequestException:
            pass
        time.sleep(1)
        
    print("Piston API is ready. Installing Python 3.11.0...")
    
    try:
        res = requests.post(
            f"{piston_url}/api/v2/packages",
            json={"language": "python", "version": "3.11.0"},
            timeout=30
        )
        if res.status_code == 200:
            print("Python 3.11.0 installed successfully on Piston.")
        elif res.status_code == 500 and "Already installed" in res.text:
            print("Python 3.11.0 is already installed on Piston.")
        else:
            print(f"Piston package install returned status {res.status_code}: {res.text}")
    except Exception as e:
        print(f"Failed to install python on Piston: {e}")

def main():
    print("="*50)
    print("       AI AGENT EVALUATION (5-LAYER FRAMEWORK)    ")
    print("="*50)
    
    init_piston()
    
    tasks = load_tasks()
    if not tasks:
        print("No tasks loaded.")
        return
        
    print(f"Loaded {len(tasks)} tasks.")
    
    all_evaluations = []
    
    for task in tasks:
        print(f"\nEvaluating Task: {task.task_id}")
        runs_data = []
        
        # 1. Run Agent N times
        for run_id in tqdm(range(1, RUNS_PER_TASK + 1), desc=f"Runs for {task.task_id}", leave=False):
            log_file = run_agent_for_task(task, run_id)
            
            with open(log_file, "r") as f:
                run_data = RunLog.model_validate_json(f.read())
                runs_data.append(run_data)
                
            # Log results to console
            if run_data.error_type is not None:
                tqdm.write(f"  -> Run {run_id}/{RUNS_PER_TASK} Failed ({run_data.error_type})")
            else:
                summary = run_data.summary
                passed = summary.tests_passed
                total = summary.tests_total
                tqdm.write(f"  -> Run {run_id}/{RUNS_PER_TASK} Success! Passed {passed}/{total} test cases.")
                
        # 2. Evaluate all 5 layers
        spec_eval = evaluate_specification(task)
        design_eval = evaluate_design(runs_data)
        conn_eval = evaluate_connecting(runs_data)
        exec_eval = evaluate_execution(runs_data)
        
        final_eval = evaluate_task(task, runs_data, spec_eval, design_eval, conn_eval, exec_eval)
        all_evaluations.append(final_eval)
        
    # 3. Aggregate into summary.json
    summary = generate_summary(all_evaluations)
    summary_path = os.path.join(RESULTS_DIR, "summary.json")
    with open(summary_path, "w") as f:
        f.write(summary.model_dump_json(indent=2))
        
    print(f"\nEvaluation complete. Summary saved to {summary_path}")
    
    # 4. Print Report
    print_evaluation_report(summary)

def generate_summary(evaluations) -> SummaryReport:
    n_tasks = len(evaluations)
    if n_tasks == 0:
        return SummaryReport(run_date="", skill_path="", n_tasks=0, n_runs_each=0, model="", aggregate=SummaryAggregate(overall_score_mean=0, specification_score_mean=0, design_score_mean=0, connecting_score_mean=0, execution_score_mean=0, accuracy_mean=0, consistency_mean=0, pass_at_1_mean=0, pass_at_3_mean=0, pass_at_5_mean=0), failure_attribution=SummaryFailureAttribution(total_failed_runs=0, specification=0, design=0, connecting=0, execution=0), evaluations=[])
        
    total_overall = sum(e.evaluation.overall_score for e in evaluations)
    total_spec = sum(e.specification.score for e in evaluations)
    total_des = sum(e.design.score for e in evaluations)
    total_conn = sum(e.connecting.score for e in evaluations)
    total_exec = sum(e.execution.score for e in evaluations)
    
    total_acc = sum(e.execution.accuracy for e in evaluations)
    total_cons = sum(e.execution.consistency for e in evaluations)
    total_pass1 = sum(e.execution.pass_at_1 for e in evaluations)
    total_pass3 = sum(e.execution.pass_at_3 for e in evaluations)
    total_pass5 = sum(e.execution.pass_at_5 for e in evaluations)
    
    total_failed = sum(e.evaluation.failed_runs for e in evaluations)
    
    attr_spec = sum(e.evaluation.attribution_summary.get("specification", 0) for e in evaluations)
    attr_des = sum(e.evaluation.attribution_summary.get("design", 0) for e in evaluations)
    attr_conn = sum(e.evaluation.attribution_summary.get("connecting", 0) for e in evaluations)
    attr_exec = sum(e.evaluation.attribution_summary.get("execution", 0) for e in evaluations)
    
    agg = SummaryAggregate(
        overall_score_mean=total_overall / n_tasks,
        specification_score_mean=total_spec / n_tasks,
        design_score_mean=total_des / n_tasks,
        connecting_score_mean=total_conn / n_tasks,
        execution_score_mean=total_exec / n_tasks,
        accuracy_mean=total_acc / n_tasks,
        consistency_mean=total_cons / n_tasks,
        pass_at_1_mean=total_pass1 / n_tasks,
        pass_at_3_mean=0.0,
        pass_at_5_mean=0.0
    )
    
    fail_attr = SummaryFailureAttribution(
        total_failed_runs=total_failed,
        specification=attr_spec,
        design=attr_des,
        connecting=attr_conn,
        execution=attr_exec
    )
    
    return SummaryReport(
        run_date=datetime.now(timezone.utc).isoformat(),
        skill_path=SKILL_PATH,
        n_tasks=n_tasks,
        n_runs_each=RUNS_PER_TASK,
        model=MODEL_NAME,
        aggregate=agg,
        failure_attribution=fail_attr,
        evaluations=evaluations
    )

if __name__ == "__main__":
    main()
