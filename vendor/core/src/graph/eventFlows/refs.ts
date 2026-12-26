/**
 * Resolving an IaC reference to a node id, and reading the two shapes an event
 * pattern arrives in. Provider-agnostic: CFN intrinsics and Terraform
 * interpolations both show up in AWS, GCP and Azure graphs.
 */

/**
 * The logical id a `Fn::GetAtt` value names: `["Role", "Arn"]`, or the long-form
 * scalar `Fn::GetAtt: Role.Arn`, which only the `!GetAtt` tag splits for us.
 */
export function getAttLogicalId(getAtt: unknown): string | undefined {
  const target =
    typeof getAtt === "string"
      ? getAtt.split(".")[0]
      : Array.isArray(getAtt)
        ? getAtt[0]
        : undefined;
  return typeof target === "string" ? target : undefined;
}

/** Resolve a CFN intrinsic ({Ref: X} / {Fn::GetAtt: [X, ...] or "X.Attr"}) to a logical id. */
export function resolveCfnRef(value: unknown): string | null {
  if (value == null || typeof value !== "object") return null;
  const obj = value as Record<string, unknown>;
  if (typeof obj.Ref === "string") return obj.Ref;
  return getAttLogicalId(obj["Fn::GetAtt"]) ?? null;
}

/**
 * Match a bare ref (id or interpolation text) against node ids, retrying
 * under the owning node's stack prefix for multi-stack CFN parses.
 */
export function scopedIdMatch(ref: string, ownerId: string, nodeIds: Set<string>): string | null {
  if (nodeIds.has(ref)) return ref;
  const slashIdx = ownerId.lastIndexOf("/");
  if (slashIdx !== -1) {
    const scoped = `${ownerId.slice(0, slashIdx + 1)}${ref}`;
    if (nodeIds.has(scoped)) return scoped;
  }
  return null;
}

/**
 * Resolve a CFN ref to an existing node id. CDK synth keeps bare logical ids
 * inside Ref/Fn::GetAtt while multi-stack parses prefix node ids with
 * "{Stack}/" — retry the bare ref under the owning node's stack prefix.
 */
export function scopedCfnRef(value: unknown, ownerId: string, nodeIds: Set<string>): string | null {
  const ref = resolveCfnRef(value);
  if (!ref) return null;
  return scopedIdMatch(ref, ownerId, nodeIds);
}

/** Extract "type.name" from a TF interpolation like "${aws_x.y.attr}". */
export function resolveTfRef(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const m = value.match(/\$\{([a-z0-9_]+\.[A-Za-z0-9_-]+)\./);
  return m ? m[1] : null;
}

/**
 * Resolve a TF reference to an existing node id: like `resolveTfRef`, but an
 * index (`aws_x.y[each.key].name`) may follow the label, and the id is retried
 * under the owning node's module-folder prefix (`api/aws_x.y`), which
 * `mergeTerraformModules` adds once more than one folder declares resources.
 */
export function scopedTfRef(value: unknown, ownerId: string, nodeIds: Set<string>): string | null {
  if (typeof value !== "string") return null;
  const m = value.match(/\$\{([a-z0-9_]+\.[A-Za-z0-9_-]+)[.[]/);
  return m ? scopedIdMatch(m[1], ownerId, nodeIds) : null;
}

/** Every node id a TF value names anywhere inside it, prefix- and index-tolerant like `scopedTfRef`. */
export function scopedTfRefsIn(value: unknown, ownerId: string, nodeIds: Set<string>): Set<string> {
  const found = new Set<string>();
  const text = JSON.stringify(value ?? null);
  for (const m of text.matchAll(/\$\{([a-z0-9_]+\.[A-Za-z0-9_-]+)[.[}]/g)) {
    const id = scopedIdMatch(m[1], ownerId, nodeIds);
    if (id) found.add(id);
  }
  return found;
}

/** Parse an event pattern that may be a CFN object or a Terraform JSON string. */
export function parsePattern(raw: unknown): Record<string, unknown> | null {
  if (raw != null && typeof raw === "object" && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      if (parsed != null && typeof parsed === "object" && !Array.isArray(parsed)) return parsed;
    } catch {
      return null;
    }
  }
  return null;
}

export function stringValues(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  return value.every((v) => typeof v === "string") ? (value as string[]) : null;
}
