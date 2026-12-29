export interface ApiFailure {
  success: false;
  message: string;
  errors?: string[];
  code?: string;
}

export interface ApiResponse<T> {
  success?: boolean;
  message?: string;
  data: T;
  errors?: string[];
}
