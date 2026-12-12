export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: "ADMIN" | "WAITER" | string;
  createdAt?: string;
  updatedAt?: string;
}

export interface LoginPayload {
  email: string;
  password: string;
  rememberDevice?: boolean;
}

export interface ChangePasswordPayload {
  oldPassword: string;
  newPassword: string;
}

export interface UpdateProfilePayload {
  name: string;
  email: string;
  password: string;
}

export interface CreateWaiterPayload {
  name: string;
  email: string;
  password: string;
}
