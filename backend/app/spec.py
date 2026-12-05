"""Turns a project's diagram into a plain-text spec Claude can work from (used in phase 2)."""
from .models import Project


def project_to_spec(project: Project, block_ids: set[str] | None = None) -> str:
    blocks = [b for b in project.blocks if block_ids is None or b.id in block_ids]
    names = {b.id: b.name for b in project.blocks}
    lines = [f"# System: {project.name}", "", project.description.strip() or "(no description)", "", "## Components"]
    for b in blocks:
        tech = f" ({b.tech})" if b.tech else ""
        count = f" x{b.instances}" if (b.instances or 1) > 1 else ""
        lines.append(f"### {b.name} [{b.kind}]{tech}{count}")
        if b.parent_id and b.parent_id in names:
            lines.append(f"Runs inside: {names[b.parent_id]}")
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
            proto += f" ({e.kind})" if e.kind and e.kind != "request" else ""
            label = f": {e.label}" if e.label else ""
            lines.append(f"- {names.get(e.source_id, '?')} -> {names.get(e.target_id, '?')}{proto}{label}")
            if e.description:
                lines.append(f"  {e.description.strip()}")
    return "\n".join(lines).strip() + "\n"
