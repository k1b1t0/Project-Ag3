import argparse
import sys
from runner.runner import run_evaluation
from metrics.calculator import calculate_metrics, log_and_save_metrics

def main():
    parser = argparse.ArgumentParser(description="Eval Runner and Metrics Calculator for HumanEval")
    parser.add_argument("--start", type=int, default=0, help="Starting index of HumanEval tasks")
    parser.add_argument("--end", type=int, default=5, help="Ending index of HumanEval tasks (exclusive)")
    parser.add_argument("--runs", type=int, default=5, help="Number of passes (runs) per task")
    parser.add_argument("--tasks-per-minute", type=int, default=10, help="Number of tasks to evaluate before waiting 1 minute")
    
    args = parser.parse_args()

    print("="*50)
    print("         AI AGENT CODE EVALUATION SUITE         ")
    print("="*50)
    print(f"Tasks: {args.start} to {args.end-1} | Runs per Task: {args.runs} | Tasks per minute: {args.tasks_per_minute}\n")

    try:
        results_file = run_evaluation(
            start=args.start,
            end=args.end,
            runs=args.runs,
            tasks_per_minute=args.tasks_per_minute
        )
        
        print("\nCalculating metrics...")
        metrics = calculate_metrics(results_file=results_file, max_k=args.runs)
        log_and_save_metrics(metrics, output_file="results/summary.json")

    except KeyboardInterrupt:
        print("\nExecution interrupted by user.")
        sys.exit(130)
    except Exception as e:
        print(f"\nExecution failed: {e}")
        sys.exit(1)

if __name__ == "__main__":
    main()
