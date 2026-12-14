// Every user-facing string of the user-management screens (design 002, 8.10).
// Texts the server also sends (section 5.2) must match it word for word.

export const YOUR_HOME = 'Your home';

export const MEMBERS_TITLE = 'Members';
export const MEMBERS_CAPTION = 'Manage people and registration';
export const MEMBERS_HINT = 'Opens the list of people in this home';
export const ACCOUNT_TITLE = 'Account';
export const ACCOUNT_CAPTION = 'Your details and account';

export const peopleHeading = (count: number): string => `People in this home (${count})`;

export const BADGE_YOU = 'You';
export const BADGE_OWNER = 'Owner';
export const BADGE_MEMBER = 'Member';

export const ACTION_MAKE_OWNER = 'Make owner';
export const ACTION_STEP_DOWN = 'Step down to member';
export const ACTION_DELETE = 'Delete account';

export const makeOwnerLabel = (name: string): string => `Make ${name} an owner`;
export const deleteAccountLabel = (name: string): string => `Delete ${name}'s account`;

export const CAPTION_LAST_OWNER = "You're the only owner. A home needs at least one owner.";
export const CAPTION_OTHER_OWNER = 'Owners manage their own role and account.';
export const HINT_ONLY_YOU =
  'Only you so far. When registration is on, people who create an account on this server join your home as members.';

export const CANCEL = 'Cancel';

export const confirmPromoteTitle = (name: string): string => `Make ${name} an owner?`;
export const confirmPromoteText = (name: string): string =>
  `${name} will be able to manage members and registration, and make other people owners. Only ${name} can undo this, by stepping down.`;
export const CONFIRM_PROMOTE_BUTTON = 'Yes, make owner';

export const CONFIRM_STEP_DOWN_TITLE = 'Step down to member?';
export const CONFIRM_STEP_DOWN_TEXT =
  'You will no longer be able to manage members or registration. Another owner can make you an owner again.';
export const CONFIRM_STEP_DOWN_BUTTON = 'Yes, step down';

export const confirmDeleteTitle = (name: string): string => `Delete ${name}'s account?`;
export const confirmDeleteText = (name: string, registrationOpen: boolean): string =>
  `${name} will be signed out on all their devices and can't sign in again. This can't be undone.` +
  (registrationOpen ? ' While registration is on, they could create a new account.' : '');
export const CONFIRM_DELETE_BUTTON = 'Yes, delete';

export const nowOwner = (name: string): string => `${name} is now an owner.`;
export const NOW_MEMBER_TITLE = "You're now a member";
export const NOW_MEMBER_TEXT = 'You can no longer manage members.';
export const accountDeleted = (name: string): string => `${name}'s account was deleted.`;

export const REFUSAL_TITLE = "Can't do that";
export const ALREADY_GONE_TITLE = 'Already removed';
export const ALREADY_GONE_TEXT = 'This person is no longer a member of this home.';
export const LOST_OWNERSHIP = "You're no longer an owner of this home.";
export const OK = 'OK';

export const REGISTRATION_HEADING = 'Registration';
export const REGISTRATION_LABEL = 'Allow new accounts';
export const REGISTRATION_ON =
  'On. Anyone who can reach this server can create an account. New accounts join your home as members.';
export const REGISTRATION_OFF =
  'Off. Nobody can create a new account. People who already have one can still sign in.';
export const REGISTRATION_LOCKED =
  'Off. Locked by the server setting REGISTRATION_ENABLED=false. Change that setting on the server to use this switch.';
export const REGISTRATION_LOADING = 'Checking registration…';
export const REGISTRATION_ERROR = "Couldn't load the registration setting.";
export const REGISTRATION_ANNOUNCE_ON = 'Registration turned on';
export const REGISTRATION_ANNOUNCE_OFF = 'Registration turned off';

export const ACCOUNT_DELETE_HEADING = 'Delete my account';
export const ACCOUNT_DELETE_TEXT =
  "This deletes your account from this home server and signs you out on all your devices. This can't be undone.";
export const ACCOUNT_LAST_OWNER =
  "You're the only owner of this home, so you can't delete your account yet. A home needs at least one owner. Make someone else an owner on the Members page first.";
export const ACCOUNT_GO_TO_MEMBERS = 'Go to Members';
export const ACCOUNT_PHONE_EMPTY = 'Not added';

export const SHEET_TITLE = 'Delete your account?';
export const SHEET_TEXT =
  "Enter your password to confirm. You will be signed out on all your devices and can't sign in again with this account.";
export const SHEET_DELETE_BUTTON = 'Delete my account';
export const SHEET_ENTER_PASSWORD = 'Enter your password.';
export const WRONG_PASSWORD = 'That password is incorrect.';

export const ACCOUNT_DELETED_NOTICE = 'Your account has been deleted.';
export const SIGNED_OUT_NOTICE = "You've been signed out. Please sign in again.";

export const REGISTER_CLOSED_TITLE = 'Registration is closed on this server';
export const REGISTER_CLOSED_TEXT =
  'Ask an owner of this home to turn on registration in the app, then try again.';
export const REGISTER_CLOSED_RETRY = 'Try again';
export const REGISTER_CLOSED_BACK = 'Back to sign in';

export const MEMBERS_LOADING_LABEL = 'Loading members';
export const CANT_REACH_TITLE = "Can't reach your home server";
export const RETRY = 'Retry';
