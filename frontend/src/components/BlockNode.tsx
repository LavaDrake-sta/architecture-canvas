import { memo } from "react";
import { Handle, NodeResizer, Position, type Node, type NodeProps } from "@xyflow/react";
import type { Block } from "../api";
import { KINDS, techLogo } from "../kinds";

export type BlockNodeData = { block: Block; onResized?: (id: string, box: { x: number; y: number; width: number; height: number }) => void };
export type BlockNodeType = Node<BlockNodeData, "block" | "group">;

// In loose connection mode every handle can start or end a connection.
function Handles() {
  return (
    <>
      <Handle type="source" position={Position.Top} id="t" />
      <Handle type="source" position={Position.Left} id="l" />
      <Handle type="source" position={Position.Right} id="r" />
      <Handle type="source" position={Position.Bottom} id="b" />
    </>
  );
}

function TechTag({ tech }: { tech: string }) {
  const logo = techLogo(tech);
  const Logo = logo?.icon;
  return (
    <span className="bn-tech">
      {Logo && <Logo size={12} color={logo!.color} />}
      {tech}
    </span>
  );
}

// A component on the canvas: coloured icon tile, type, name, technology, how many copies.
function BlockNodeView({ data, selected }: NodeProps<BlockNodeType>) {
  const { block } = data;
  const meta = KINDS[block.kind] ?? KINDS.external;
  const Icon = meta.icon;
  const many = block.instances > 1;
  return (
    <div
      className={`bn${selected ? " selected" : ""}${many ? " many" : ""}`}
      style={{ ["--c" as string]: meta.color }}
      title={block.description || meta.hint}
    >
      <Handles />
      <div className="bn-icon"><Icon size={22} /></div>
      <div className="bn-text">
        <div className="bn-kind">{meta.label}</div>
        <div className="bn-name">{block.name}</div>
        {(block.tech || block.operations.length > 0) && (
          <div className="bn-meta">
            {block.tech && <TechTag tech={block.tech} />}
            {block.operations.length > 0 && <span className="bn-ops">{block.operations.length} ops</span>}
          </div>
        )}
      </div>
      {many && <span className="bn-count" title={`${block.instances} instances`}>×{block.instances}</span>}
    </div>
  );
}

// A box that other blocks sit inside: Docker host, Kubernetes cluster, network, server...
function GroupNodeView({ id, data, selected }: NodeProps<BlockNodeType>) {
  const { block, onResized } = data;
  const meta = KINDS[block.kind] ?? KINDS.group;
  const Icon = meta.icon;
  return (
    <div className={`gn${selected ? " selected" : ""}`} style={{ ["--c" as string]: meta.color }}>
      <NodeResizer
        isVisible={selected}
        minWidth={220}
        minHeight={140}
        lineStyle={{ borderColor: meta.color }}
        handleStyle={{ background: meta.color, width: 8, height: 8 }}
        onResizeEnd={(_, p) => onResized?.(id, p)}
      />
      <Handles />
      <div className="gn-head">
        <Icon size={15} />
        <span className="gn-kind">{meta.label}</span>
        <span className="gn-name">{block.name}</span>
        {block.tech && <TechTag tech={block.tech} />}
        {block.instances > 1 && <span className="bn-count static">×{block.instances}</span>}
      </div>
    </div>
  );
}

export const BlockNode = memo(BlockNodeView);
export const GroupNode = memo(GroupNodeView);
