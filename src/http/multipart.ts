export function errorCode(err: unknown): unknown {
  return typeof err === 'object' && err !== null && 'code' in err ? err.code : undefined;
}

export function hasStatusCode(err: unknown): boolean {
  return (
    typeof err === 'object' && err !== null && 'statusCode' in err && typeof err.statusCode === 'number'
  );
}
