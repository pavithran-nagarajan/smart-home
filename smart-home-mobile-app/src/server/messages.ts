// Fixed, user-facing texts for the server page (design 8.1). Raw errors are never shown.
export const E1 = 'Enter your server address.';
export const E2 = 'Enter an address like 192.168.1.20:8000 or https://home.example.com.';
export const E3 = 'The address must start with http:// or https://, or with the host name.';
export const E4 = 'Remove the user name and password from the address.';
export const E5 = 'Use https:// for a server outside your home network.';
export const E6 =
  "Can't reach a server at this address. Check the address and port, and that the server is running.";
export const E7 = 'This address is not a Smart Home server.';
export const E8 =
  'This server needs a different version of the app. Update the app and the server.';
export const E9 = "Couldn't save the server on this phone. Try again.";
export const E10 = 'This address now belongs to a different server. Register it again below.';
export const E11 = 'You can save up to 20 servers.';

// Removing a saved server and opening one whose sign-in has ended (design 001-002 update, 4.10).
export const REMOVE = 'Remove';
export const removeLabel = (name: string): string => `Remove ${name}`;
export const removeTitle = (name: string): string => `Remove ${name}?`;
export const REMOVE_TEXT =
  'This phone will forget this server and sign you out of it. Your account and everything on the server stay as they are.';
export const REMOVE_ACTIVE_EXTRA = " You'll go back to the server list.";
export const REMOVE_CANCEL = 'Cancel';
export const REMOVE_CONFIRM = 'Yes, remove';
export const REMOVING = 'Removing...';
export const removedAnnouncement = (name: string): string => `${name} removed.`;
export const sessionEndedNotice = (name: string): string =>
  `Your sign-in to ${name} has ended. It may have expired, or your account may have been removed. Please sign in again.`;
