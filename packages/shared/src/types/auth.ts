import type { AvatarDNA } from './avatar.js';
import type { UserProfile } from './world.js';

export interface AuthCredentials {
  email: string;
  password: string;
}

export interface AuthResponse {
  token: string;
  user: UserProfile;
}

export interface AuthMeResponse {
  user: UserProfile;
  /** Renewed by the server only after authenticating the current session. */
  token?: string;
}

export interface ApiErrorResponse {
  error: string;
  code?: string;
}

export interface AccountCharacterResponse {
  character: AvatarDNA | null;
}
