import type { UserProfile } from './world.js';

export interface AuthCredentials {
  username: string;
  password: string;
}

export interface AuthResponse {
  token: string;
  user: UserProfile;
}

export interface AuthMeResponse {
  user: UserProfile;
}

export interface ApiErrorResponse {
  error: string;
  code?: string;
}
