import { Button } from "../../../shared/ui/Button";
import { Input, Checkbox } from "../../../shared/ui/Fields";
import { FormField } from "../../../shared/ui/FormField";
import { Card, CardBody } from "../../../shared/ui/Card";
import { BrandImage } from "../../../shared/BrandImage";
import { usePublicShop } from "../../customer/usePublicShop";
import { ORDERING_SHOP } from "../../customer/publicMenu";
import { useStaffTheme } from "../layout/useStaffTheme";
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
  const profile = usePublicShop(ORDERING_SHOP);
  const shop = profile === ORDERING_SHOP ? undefined : profile;
  useStaffTheme(shop);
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
      style={{
        backgroundImage:
          "radial-gradient(ellipse at top, color-mix(in srgb, var(--primary) 12%, transparent), transparent 70%)",
        minHeight: "calc(100vh - var(--demo-notice-height, 0px))",
      }}
      className="flex min-h-screen items-center justify-center bg-background px-4 py-8"
    >
      <Card as="div" className="w-full max-w-md">
        <CardBody>
          <div className="mb-6 text-center">
            <BrandImage
              src={shop?.logoUrl}
              alt=""
              className="mx-auto mb-4 h-16 w-16 rounded-2xl bg-white object-contain"
            />
            <h1 className="text-2xl font-semibold tracking-tight [overflow-wrap:anywhere]">
              {shop?.name || PRODUCT_IDENTITY.name}
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">Staff sign in</p>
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
                <p className="text-xs">
                  These accounts are only for this temporary fictional demo.
                </p>
              </div>
            )}
            <FormField id="login-email" label="Email" error={errors.email?.message}>
              <Input
                type="email"
                autoComplete="username"
                placeholder="admin@example.invalid"
                {...register("email", {
                  required: "Email is required",
                })}
              />
            </FormField>

            <FormField id="login-password" label="Password" error={errors.password?.message}>
              <div className="relative">
                <Input
                  type={isPasswordVisible ? "text" : "password"}
                  className="pr-12"
                  autoComplete="current-password"
                  placeholder="••••••••"
                  {...register("password", {
                    required: "Password is required",
                    minLength: {
                      value: 6,
                      message: "Password must be at least 6 characters",
                    },
                  })}
                />
                <Button
                  variant="ghost"
                  size="icon"
                  className="absolute inset-y-0 right-0"
                  onClick={() => setIsPasswordVisible((prev) => !prev)}
                  aria-label={isPasswordVisible ? "Hide password" : "Show password"}
                  title={isPasswordVisible ? "Hide password" : "Show password"}
                >
                  {isPasswordVisible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </Button>
              </div>
            </FormField>

            <label className="flex items-center gap-3 rounded-lg border border-border px-3 py-2 text-sm">
              <Checkbox {...register("rememberDevice")} />
              Keep this device signed in
            </label>

            <Button type="submit" className="w-full" busy={isSubmitting}>
              {isSubmitting ? "Signing in..." : "Sign in"}
            </Button>
          </form>
          <RestaurantSwitchControl location="login" />
        </CardBody>
      </Card>
    </div>
  );
};
