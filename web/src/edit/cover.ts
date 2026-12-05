/** A pending change to a recipe's cover, held by the Edit screen until Save. */
export type CoverChange = { kind: 'set'; image: Blob } | { kind: 'remove' };
