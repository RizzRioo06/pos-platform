import { PRODUCT_IDENTITY } from "../../../config/product";
import { useDemoRuntime } from "../../../demo/context";
import axios from "axios";
import { Eye, EyeOff } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import { useAuthStore } from "../../../stores/authStore";
import { getErrorMessage } from "../../../utils/errors";
import { getDefaultAdminPath } from "../../../routes/adminAccess";
import { RestaurantSwitchControl } from "../components/RestaurantSwitchControl";

interface LoginFormValues {
  email: string;
  password: string;
  rememberDevice: boolean;
}

export const LoginPage = () => {
  const runtime = useDemoRuntime();
  const navigate = useNavigate();
  const login = useAuthStore((state) => state.login);
  const [isPasswordVisible, setIsPasswordVisible] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    defaultValues: {
      email: "",
      password: "",
      rememberDevice: true,
    },
  });

  const onSubmit = async (values: LoginFormValues) => {
    try {
      await login(values);
      const user = useAuthStore.getState().user;
      toast.success("Welcome back!");
      navigate(getDefaultAdminPath(user?.role), { replace: true });
    } catch (error) {
      if (axios.isAxiosError(error)) {
        const status = error.response?.status;
        if (status === 401 || status === 404) {
          toast.error("Username or password is invalid");
          return;
        }
      }

      toast.error(getErrorMessage(error, "Login failed"));
    }
  };

  return (
    <div
      style={{ minHeight: "calc(100vh - var(--demo-notice-height, 0px))" }}
      className="flex min-h-screen items-center justify-center bg-background px-4"
    >
      <div className="w-full max-w-md rounded-2xl border border-border bg-card p-8 shadow-lg">
        <div className="mb-6 text-center">
          <p className="mb-1 text-sm text-muted-foreground">{PRODUCT_IDENTITY.name}</p>
          <h1 className="text-xl font-semibold">Admin Login</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Sign in to manage orders, menus, and reports
          </p>
        </div>

        <form className="space-y-4" onSubmit={handleSubmit(onSubmit)}>
          {runtime.demoMode && (
            <div className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
              <strong>Public demo logins</strong>
              {runtime.accounts?.map((account) => (
                <p key={account.role}>
                  {account.role}: <code>{account.email}</code> / <code>{account.password}</code>
                </p>
              ))}
              <p className="text-xs">These accounts are only for this temporary fictional demo.</p>
            </div>
          )}
          <div>
            <label className="text-sm">Email</label>
            <input
              type="email"
              className="mt-1 w-full rounded-lg border border-border bg-input-background px-3 py-2"
              placeholder="admin@example.invalid"
              {...register("email", {
                required: "Email is required",
              })}
            />
            {errors.email && (
              <p className="mt-1 text-xs text-destructive">{errors.email.message}</p>
            )}
          </div>

          <div>
            <label className="text-sm">Password</label>
            <div className="relative mt-1">
              <input
                type={isPasswordVisible ? "text" : "password"}
                className="w-full rounded-lg border border-border bg-input-background px-3 py-2 pr-10"
                placeholder="••••••••"
                {...register("password", {
                  required: "Password is required",
                  minLength: {
                    value: 6,
                    message: "Password must be at least 6 characters",
                  },
                })}
              />
              <button
                type="button"
                className="absolute inset-y-0 right-2 flex items-center text-muted-foreground hover:text-foreground"
                onClick={() => setIsPasswordVisible((prev) => !prev)}
                aria-label={isPasswordVisible ? "Hide password" : "Show password"}
                title={isPasswordVisible ? "Hide password" : "Show password"}
              >
                {isPasswordVisible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            {errors.password && (
              <p className="mt-1 text-xs text-destructive">{errors.password.message}</p>
            )}
          </div>

          <label className="flex items-center gap-3 rounded-lg border border-border px-3 py-2 text-sm">
            <input type="checkbox" className="h-4 w-4" {...register("rememberDevice")} />
            Keep this device signed in
          </label>

          <button
            type="submit"
            className="w-full rounded-lg bg-primary px-4 py-2 text-primary-foreground hover:bg-primary/90"
            disabled={isSubmitting}
          >
            {isSubmitting ? "Signing in..." : "Sign in"}
          </button>
        </form>
        <RestaurantSwitchControl location="login" />
      </div>
    </div>
  );
};
