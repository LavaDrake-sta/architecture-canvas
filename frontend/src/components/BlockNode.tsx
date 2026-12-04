import { memo } from "react";
import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import type { Block } from "../api";
import { KINDS } from "../kinds";

export type BlockNodeData = { block: Block };
export type BlockNodeType = Node<BlockNodeData, "block">;

function BlockNodeView({ data, selected }: NodeProps<BlockNodeType>) {
  const { block } = data;
  const meta = KINDS[block.kind];
  const Icon = meta.icon;
  return (
    <div className={`block-node${selected ? " selected" : ""}`} style={{ borderColor: meta.color }}>
      {/* In loose connection mode every handle can start or end a connection. */}
      <Handle type="source" position={Position.Top} id="t" />
      <Handle type="source" position={Position.Left} id="l" />
      <div className="block-node-head" style={{ background: meta.color }}>
        <Icon size={16} />
        <span>{meta.label}</span>
        {block.tech && <span className="block-node-tech">{block.tech}</span>}
      </div>
      <div className="block-node-body">
        <div className="block-node-name">{block.name}</div>
        {block.operations.length > 0 && (
          <div className="block-node-ops">{block.operations.length} operations</div>
        )}
      </div>
      <Handle type="source" position={Position.Right} id="r" />
      <Handle type="source" position={Position.Bottom} id="b" />
    </div>
  );
}

export const BlockNode = memo(BlockNodeView);
