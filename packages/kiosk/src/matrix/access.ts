export interface FrameAccess {
  removed: ReadonlySet<string>;
  contacts: ReadonlySet<string>;
  admins: ReadonlySet<string>;
  configured: ReadonlySet<string>;
}

export const mayReachFrame = (access: FrameAccess, userId: string): boolean =>
  !access.removed.has(userId) &&
  (access.contacts.has(userId) || access.admins.has(userId) || access.configured.has(userId));

export interface ControlClaim {
  creatorId: string | null;
  markerSenderId: string | null;
}

export const isControlClaimValid = (claim: ControlClaim, selfId: string): boolean =>
  claim.creatorId === selfId && claim.markerSenderId === selfId;
