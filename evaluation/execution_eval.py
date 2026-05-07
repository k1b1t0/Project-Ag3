import math

def calculate_combinations(n, k):
    if k > n or k < 0:
        return 0
    return math.factorial(n) // (math.factorial(k) * math.factorial(n - k))

from typing import List
from schemas.models import RunLog, ExecEval

def evaluate_execution(runs: List[RunLog]) -> ExecEval:
    """
    Evaluates accuracy, pass@k, and consistency from execution logs.
    """
    run_results = []
    run_pattern = ""
    total_latency = 0
    
    for run in runs:
        # A run passes if error_type is None and final_status is done
        tests = run.test_results
        passed = all(t.passed for t in tests) if tests else False
        run_results.append(passed)
        run_pattern += "1" if passed else "0"
        total_latency += run.latency_ms
        
    n_runs = len(runs)
    if n_runs == 0:
        return ExecEval(
            run_results=[],
            run_pattern="",
            accuracy=0.0,
            consistency_mode_count=0,
            consistency=0.0,
            pass_at_1=0.0,
            pass_at_3=0.0,
            pass_at_5=0.0,
            latency_ms_avg=0.0,
            score=0.0
        )
        
    accuracy = sum(run_results) / n_runs
    
    # Consistency
    counts = {"0": run_pattern.count("0"), "1": run_pattern.count("1")}
    mode_count = max(counts.values())
    consistency = mode_count / n_runs
    
    # Pass@k
    c = sum(run_results)
    n = n_runs
    
    def calc_pass_at_k(k):
        if n - c < k:
            return 1.0
        return 1.0 - calculate_combinations(n - c, k) / calculate_combinations(n, k)
        
    pass_at_1 = calc_pass_at_k(1)
    pass_at_3 = calc_pass_at_k(3)
    pass_at_5 = calc_pass_at_k(5)
    
    avg_latency = total_latency / n_runs
    
    # Weighted sub-score
    score = (accuracy * 0.5) + (consistency * 0.3) + (pass_at_1 * 0.2)
    
    return ExecEval(
        run_results=run_results,
        run_pattern=run_pattern,
        accuracy=accuracy,
        consistency_mode_count=mode_count,
        consistency=consistency,
        pass_at_1=pass_at_1,
        pass_at_3=pass_at_3,
        pass_at_5=pass_at_5,
        latency_ms_avg=avg_latency,
        score=score
    )
