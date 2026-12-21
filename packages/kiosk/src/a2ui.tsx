import type { A2uiIcon, A2uiNode } from "@kazimo/shared";
import { type CSSProperties, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ICONS } from "./icons";
import { useSunRoom } from "./sun-room";

const MAX_CONTAINER_DEPTH = 3;
const MAX_ROW_CHILDREN = 2;
const MAX_LEAVES = 12;
const MAX_LIST_ITEMS = 6;

type Container = Extract<A2uiNode, { children: A2uiNode[] }>;

function withKeys<T extends A2uiNode | string>(children: T[]): [string, T][] {
  const seen = new Map<string, number>();
  return children.map((child) => {
    const base = typeof child === "string" ? child : child.kind;
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    return [`${base}-${count}`, child];
  });
}

const isContainer = (node: A2uiNode): node is Container =>
  node.kind === "card" || node.kind === "row" || node.kind === "column";

function cappedRow(children: A2uiNode[]): A2uiNode[] {
  const kept: A2uiNode[] = [];
  let content = 0;
  for (const child of children) {
    if (child.kind === "divider") {
      if (content > 0 && content < MAX_ROW_CHILDREN) kept.push(child);
      continue;
    }
    if (content >= MAX_ROW_CHILDREN) break;
    kept.push(child);
    content += 1;
  }
  while (kept[kept.length - 1]?.kind === "divider") kept.pop();
  return kept;
}

function pruneDepth(node: A2uiNode, containerDepth: number): A2uiNode | null {
  if (!isContainer(node)) return node;
  if (containerDepth >= MAX_CONTAINER_DEPTH) return null;
  const pruned = node.children
    .map((child) => pruneDepth(child, containerDepth + 1))
    .filter((child): child is A2uiNode => child !== null);
  const children = node.kind === "row" ? cappedRow(pruned) : pruned;
  return children.length ? { ...node, children } : null;
}

function capLeaves(node: A2uiNode, budget: { left: number }): A2uiNode | null {
  if (isContainer(node)) {
    const children = node.children
      .map((child) => capLeaves(child, budget))
      .filter((child): child is A2uiNode => child !== null);
    return children.length ? { ...node, children } : null;
  }
  if (budget.left <= 0) return null;
  budget.left -= 1;
  if (node.kind === "list") return { ...node, items: node.items.slice(0, MAX_LIST_ITEMS) };
  return node;
}

export function pruneTree(tree: A2uiNode): A2uiNode | null {
  const depthPruned = pruneDepth(tree, 0);
  return depthPruned ? capLeaves(depthPruned, { left: MAX_LEAVES }) : null;
}

const FIT_STEPS = [1, 0.96, 0.92, 0.88, 0.846];

type Leaf = Exclude<A2uiNode, Container>;

type Part =
  | { kind: "node"; node: A2uiNode }
  | {
      kind: "figure";
      icon: Extract<A2uiNode, { kind: "icon" }>;
      number: Extract<A2uiNode, { kind: "number" }>;
    };

const partsOf = (children: A2uiNode[]): Part[] => {
  const parts: Part[] = [];
  for (const child of children) {
    const last = parts[parts.length - 1];
    if (child.kind === "number" && last?.kind === "node" && last.node.kind === "icon") {
      parts[parts.length - 1] = { kind: "figure", icon: last.node, number: child };
    } else if (child.kind !== "divider") {
      parts.push({ kind: "node", node: child });
    }
  }
  return parts;
};

const partKey = (part: Part, index: number) =>
  `${part.kind === "figure" ? "figure" : part.node.kind}-${index}`;

function NumberView({ node, icon }: { node: Extract<A2uiNode, { kind: "number" }>; icon?: A2uiIcon }) {
  const Icon = icon ? ICONS[icon] : null;
  return (
    <div className="a2ui-number">
      {node.label && <span className="a2ui-number-label">{node.label}</span>}
      <span className="a2ui-number-line">
        {Icon && <Icon className="a2ui-number-icon" />}
        <span className="a2ui-number-value">{node.value}</span>
      </span>
    </div>
  );
}

function LeafView({ node }: { node: Leaf }) {
  switch (node.kind) {
    case "title":
      return <div className="a2ui-title">{node.text}</div>;
    case "text":
      return <div className="a2ui-text">{node.text}</div>;
    case "number":
      return <NumberView node={node} />;
    case "image":
      return (
        <figure className="a2ui-image">
          <img src={node.url} alt="" />
          {node.caption && <figcaption>{node.caption}</figcaption>}
        </figure>
      );
    case "icon": {
      const Icon = ICONS[node.name];
      return (
        <div className="a2ui-icon">
          <Icon />
        </div>
      );
    }
    case "list":
      return (
        <ul className="a2ui-list">
          {withKeys(node.items).map(([key, item]) => (
            <li key={key}>{item}</li>
          ))}
        </ul>
      );
    case "step":
      return (
        <div className="a2ui-step">
          <span className="a2ui-step-index">{node.index}</span>
          <span className="a2ui-step-text">{node.text}</span>
        </div>
      );
    case "divider":
      return null;
  }
}

function PartView({ part, depth }: { part: Part; depth: number }) {
  if (part.kind === "figure") return <NumberView node={part.number} icon={part.icon.name} />;
  return <NodeView node={part.node} depth={depth} />;
}

function PartsView({ children, depth }: { children: A2uiNode[]; depth: number }) {
  return (
    <>
      {partsOf(children).map((part, index) => (
        <PartView key={partKey(part, index)} part={part} depth={depth} />
      ))}
    </>
  );
}

function RowView({ children, depth }: { children: A2uiNode[]; depth: number }) {
  const parts = partsOf(children);
  return (
    <div className={`a2ui-row a2ui-row-${parts.length}`}>
      {parts.map((part, index) => (
        <div key={partKey(part, index)} className="a2ui-cell">
          {index > 0 && <div className="a2ui-divider" />}
          <PartView part={part} depth={depth} />
        </div>
      ))}
    </div>
  );
}

function StackView({ node, depth }: { node: Extract<A2uiNode, { kind: "card" | "column" }>; depth: number }) {
  const [first, ...rest] = node.children;
  if (depth === 0 && first?.kind === "title" && rest.length > 0) {
    return (
      <div className="a2ui-stack a2ui-top">
        <LeafView node={first} />
        <div className="a2ui-body">
          <PartsView depth={depth + 1}>{rest}</PartsView>
        </div>
      </div>
    );
  }
  return (
    <div className={depth === 0 ? "a2ui-stack a2ui-top a2ui-centred" : "a2ui-stack"}>
      <PartsView depth={depth + 1}>{node.children}</PartsView>
    </div>
  );
}

function NodeView({ node, depth }: { node: A2uiNode; depth: number }) {
  switch (node.kind) {
    case "row":
      return <RowView depth={depth + 1}>{node.children}</RowView>;
    case "card":
    case "column":
      return <StackView node={node} depth={depth} />;
    default:
      return <LeafView node={node} />;
  }
}

export function A2uiView({ tree }: { tree: A2uiNode }) {
  const depthPruned = useMemo(() => pruneDepth(tree, 0), [tree]);
  const [fit, setFit] = useState(0);
  const [budget, setBudget] = useState(MAX_LEAVES);
  const rootRef = useRef<HTMLDivElement>(null);
  const shownTree = useRef(tree);

  if (shownTree.current !== tree) {
    shownTree.current = tree;
    setFit(0);
    setBudget(MAX_LEAVES);
  }

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root || root.scrollHeight <= root.clientHeight + 1) return;
    if (fit < FIT_STEPS.length - 1) setFit(fit + 1);
    else if (budget > 1) setBudget(budget - 1);
  });

  useSunRoom(rootRef, () => {
    const root = rootRef.current;
    return root !== null && root.scrollHeight <= root.clientHeight + 1;
  });

  if (!depthPruned) return null;
  const fitted = capLeaves(depthPruned, { left: budget });
  if (!fitted) return null;
  const style = { "--fit": FIT_STEPS[fit] } as CSSProperties;
  return (
    <div
      className={isContainer(fitted) ? "a2ui-root" : "a2ui-root a2ui-root-leaf"}
      ref={rootRef}
      style={style}
    >
      <NodeView node={fitted} depth={0} />
    </div>
  );
}
