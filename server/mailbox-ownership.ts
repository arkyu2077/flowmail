import type { MailProvider, StoredMailboxConnection } from './store';

export const normalizeMailboxAddress = (emailAddress: string | null | undefined): string | null => {
  const normalized = emailAddress?.trim().toLowerCase() ?? '';
  return normalized.length > 0 ? normalized : null;
};

export const buildMailboxOwnershipError = (
  provider: MailProvider,
  emailAddress: string,
  workspaceId: string,
): Error =>
  new Error(
    `The ${provider} mailbox ${emailAddress} is already connected to workspace ${workspaceId}. A mailbox can belong to only one workspace.`,
  );

export const findMailboxConflict = (
  connections: StoredMailboxConnection[],
  currentConnectionId: string,
  provider: MailProvider,
  emailAddress: string | null | undefined,
  workspaceId: string,
): StoredMailboxConnection | null => {
  const normalizedEmailAddress = normalizeMailboxAddress(emailAddress);
  if (!normalizedEmailAddress) {
    return null;
  }

  return (
    connections.find((connection) => {
      if (connection.id === currentConnectionId) {
        return false;
      }

      if (connection.provider !== provider) {
        return false;
      }

      if (connection.workspaceId === workspaceId) {
        return false;
      }

      return normalizeMailboxAddress(connection.emailAddress) === normalizedEmailAddress;
    }) ?? null
  );
};
