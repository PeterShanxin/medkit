import { userError } from '../i18n';
import type { ConnectedService } from './connected-client';
export async function startGitHubSignIn(_returnTo?: string): Promise<void> {
  throw userError('error.openHostedGitHub');
}
// The native app remains local. Connected accounts are currently supported in the hosted Web app.
export async function restoreConnection(): Promise<ConnectedService | null> {
  return null;
}
export function hasConnection(): boolean {
  return false;
}
export async function signInConnection(
  _key: string,
  _snapshot?: string,
): Promise<void> {
  throw userError('error.openHosted');
}
export async function signOutConnection(
  beforeClear: () => void = () => {},
): Promise<void> {
  beforeClear();
}
export function watchConnection(_changed: () => void): () => void {
  return () => {};
}
