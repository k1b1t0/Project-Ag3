import os
from rich.console import Console
from rich.table import Table
from rich.panel import Panel
from rich.columns import Columns
from schemas.models import SummaryReport

def print_evaluation_report(summary: SummaryReport):
    console = Console()

    # 1. Header and General Info
    header = Panel(
        f"[bold blue]Evaluation Report[/bold blue]\n"
        f"[bold white]Date:[/bold white] {summary.run_date}\n"
        f"[bold white]Skill Path:[/bold white] {summary.skill_path}\n"
        f"[bold white]Model:[/bold white] {summary.model}\n"
        f"[bold white]Tasks:[/bold white] {summary.n_tasks} | [bold white]Runs per Task:[/bold white] {summary.n_runs_each}",
        expand=False,
        border_style="cyan"
    )
    console.print(header)

    # 2. Aggregate Metrics
    agg = summary.aggregate
    metrics_table = Table(title="Aggregate Metrics", box=None)
    metrics_table.add_column("Metric", style="magenta")
    metrics_table.add_column("Value", style="bold green")

    metrics_table.add_row("Overall Score Mean", f"{agg.overall_score_mean:.2f}")
    metrics_table.add_row("Specification Score Mean", f"{agg.specification_score_mean:.2f}")
    metrics_table.add_row("Design Score Mean", f"{agg.design_score_mean:.2f}")
    metrics_table.add_row("Connecting Score Mean", f"{agg.connecting_score_mean:.2f}")
    metrics_table.add_row("Execution Score Mean", f"{agg.execution_score_mean:.2f}")
    metrics_table.add_row("Accuracy (Tests Passed)", f"{agg.accuracy_mean * 100:.1f}%")
    metrics_table.add_row("Consistency", f"{agg.consistency_mean * 100:.1f}%")
    metrics_table.add_row("Pass@1", f"{agg.pass_at_1_mean * 100:.1f}%")
    
    # Failure Attribution
    fa = summary.failure_attribution
    fa_table = Table(title="Failure Attribution", box=None)
    fa_table.add_column("Layer", style="yellow")
    fa_table.add_column("Count", style="bold red")
    fa_table.add_row("Total Failed Runs", str(fa.total_failed_runs))
    fa_table.add_row("Specification", str(fa.specification))
    fa_table.add_row("Design", str(fa.design))
    fa_table.add_row("Connecting", str(fa.connecting))
    fa_table.add_row("Execution", str(fa.execution))

    console.print(Columns([metrics_table, fa_table]))

    # 3. Detailed Per-Run Results
    detailed_table = Table(title="Detailed Run Results", border_style="dim")
    detailed_table.add_column("Run ID", style="bold white")
    detailed_table.add_column("Spec", justify="center")
    detailed_table.add_column("Design", justify="center")
    detailed_table.add_column("Conn", justify="center")
    detailed_table.add_column("Exec", justify="center")
    detailed_table.add_column("Overall", justify="center", style="bold yellow")

    # Weights for overall score calculation
    W_SPEC, W_DES, W_CONN, W_EXEC = 0.1, 0.1, 0.1, 0.7

    for eval_res in summary.evaluations:
        task_id = eval_res.evaluation.task_id
        
        # Specification and Design are common to the task
        spec_score = eval_res.specification.score
        design_score = eval_res.design.score
        
        # Execution and Connection can vary, but for the table we'll show individual run success
        for i, passed in enumerate(eval_res.execution.run_results):
            run_index = i + 1
            exec_run_score = 1.0 if passed else 0.0
            
            # Connection score for this run (approximated from aggregate if not stored per run)
            # For now, let's use the aggregate connecting score for all runs
            conn_score = eval_res.connecting.score
            
            overall_run_score = (
                spec_score * W_SPEC +
                design_score * W_DES +
                conn_score * W_CONN +
                exec_run_score * W_EXEC
            )
            
            detailed_table.add_row(
                f"{task_id}_{run_index}",
                f"{spec_score:.2f}",
                f"{design_score:.2f}",
                f"{conn_score:.2f}",
                f"{exec_run_score:.2f}",
                f"{overall_run_score:.2f}"
            )

    console.print(detailed_table)
    console.print("\n[bold green]✓ Done![/bold green]")
