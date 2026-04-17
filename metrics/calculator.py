import json
import math
from collections import defaultdict

def calculate_metrics(results_file="results.jsonl", max_k=5):
    try:
        with open(results_file, "r", encoding="utf-8") as f:
            lines = f.readlines()
    except FileNotFoundError:
        print(f"File {results_file} not found.")
        return None

    records = [json.loads(line) for line in lines if line.strip()]
    if not records:
        print("No results found.")
        return None

    total_runs = len(records)
    total_passed = sum(1 for r in records if r.get("passed"))
    accuracy = total_passed / total_runs if total_runs > 0 else 0

    # Group by task_id to calculate Pass@k and Consistency
    task_groups = defaultdict(list)
    for r in records:
        task_groups[r["task_id"]].append(r)

    task_stats = {}
    for task_id, runs in task_groups.items():
        n = len(runs)
        c = sum(1 for r in runs if r.get("passed"))
        task_stats[task_id] = {"n": n, "c": c}

    pass_at_k = {}
    for k in range(1, max_k + 1):
        task_pass_probs = []
        for task_id, stats in task_stats.items():
            n = stats["n"]
            c = stats["c"]
            if n >= k:
                if n - c >= k:
                    # probability of NOT finding any correct in k samples is comb(n-c, k) / comb(n, k)
                    prob_not_pass = math.comb(n - c, k) / math.comb(n, k)
                    prob_pass = 1.0 - prob_not_pass
                else:
                    prob_pass = 1.0
                task_pass_probs.append(prob_pass)
        
        if task_pass_probs:
            pass_at_k[f"pass@{k}"] = sum(task_pass_probs) / len(task_pass_probs)

    # Consistency: % of tasks where c == n
    consistent_tasks = sum(1 for s in task_stats.values() if s["c"] == s["n"] and s["n"] > 0)
    total_valid_tasks = len([s for s in task_stats.values() if s["n"] > 0])
    consistency = consistent_tasks / total_valid_tasks if total_valid_tasks > 0 else 0

    # Error distribution
    error_counts = defaultdict(int)
    for r in records:
        if not r.get("passed"):
            err = r.get("error_type", "Unknown")
            error_counts[err] += 1
            
    total_errors = sum(error_counts.values())
    error_distribution = {}
    for err, count in error_counts.items():
        error_distribution[err] = count / total_errors if total_errors > 0 else 0

    metrics = {
        "accuracy": float(f"{accuracy:.4f}"),
        "consistency": float(f"{consistency:.4f}"),
        "pass@k": {k: float(f"{v:.4f}") for k, v in pass_at_k.items()},
        "error_distribution": {k: float(f"{v:.4f}") for k, v in error_distribution.items()},
        "totals": {
            "total_runs": total_runs,
            "total_passed": total_passed,
            "total_errors": total_errors,
            "total_tasks": len(task_stats)
        }
    }
    
    return metrics

def log_and_save_metrics(metrics, output_file="summary.json"):
    if not metrics:
        return
        
    with open(output_file, "w", encoding="utf-8") as f:
        json.dump(metrics, f, indent=4)
        
    print("\n" + "="*50)
    print("                EVALUATION METRICS                ")
    print("="*50)
    print(f"Tasks evaluated: {metrics['totals']['total_tasks']}")
    print(f"Total Runs     : {metrics['totals']['total_runs']}")
    print(f"Total Passed   : {metrics['totals']['total_passed']}")
    print(f"Total Errors   : {metrics['totals']['total_errors']}")
    print("-" * 50)
    print(f"Accuracy       : {metrics['accuracy'] * 100:.2f}%")
    print(f"Consistency    : {metrics['consistency'] * 100:.2f}%")
    print("-" * 50)
    print("Pass@K Metrics:")
    for key, val in metrics['pass@k'].items():
        print(f"  {key:<10}: {val * 100:.2f}%")
    print("-" * 50)
    if metrics['error_distribution']:
        print("Error Distribution:")
        sorted_errors = sorted(metrics['error_distribution'].items(), key=lambda x: x[1], reverse=True)
        for err, pct in sorted_errors:
            print(f"  {err:<20}: {pct * 100:.2f}%")
    print("="*50)
    print(f"Metrics saved to {output_file}\n")
