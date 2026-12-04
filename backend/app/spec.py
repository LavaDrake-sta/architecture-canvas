"""Turns a project's diagram into a plain-text spec Claude can work from (used in phase 2)."""
from .models import Project


def project_to_spec(project: Project, block_ids: set[str] | None = None) -> str:
    blocks = [b for b in project.blocks if block_ids is None or b.id in block_ids]
    names = {b.id: b.name for b in project.blocks}
    lines = [f"# System: {project.name}", "", project.description.strip() or "(no description)", "", "## Components"]
    for b in blocks:
        tech = f" ({b.tech})" if b.tech else ""
        lines.append(f"### {b.name} [{b.kind.value}]{tech}")
        if b.description:
            lines.append(b.description.strip())
        for op in b.operations:
            lines.append(f"- {op}")
        lines.append("")
    ids = {b.id for b in blocks}
    edges = [e for e in project.edges if e.source_id in ids or e.target_id in ids]
    if edges:
        lines.append("## Connections")
        for e in edges:
            proto = f" via {e.protocol}" if e.protocol else ""
            label = f": {e.label}" if e.label else ""
            lines.append(f"- {names.get(e.source_id, '?')} -> {names.get(e.target_id, '?')}{proto}{label}")
            if e.description:
                lines.append(f"  {e.description.strip()}")
    return "\n".join(lines).strip() + "\n"
