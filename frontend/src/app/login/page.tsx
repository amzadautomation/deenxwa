"use client";

import { useState } from "react";
import Link from "next/link";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { ArrowRight, BarChart3, Eye, EyeOff, Lock, LogIn, Mail, ShieldCheck, User, Users, Zap } from "lucide-react";

import { AuthLayout, type AuthPanel } from "@/components/auth/auth-layout";
import { extractErrorMessage, useAuth } from "@/context/auth-context";
import { cn } from "@/lib/utils";
import { loginSchema, type LoginFormValues } from "@/lib/validation";

const LOGIN_PANEL: AuthPanel = {
  badgeIcon: ShieldCheck,
  badge: "Welcome Back",
  heading: (
    <>
      Sign in to
      <br />
      DeenX <span className="text-brand">WA</span>
    </>
  ),
  description: "Manage your WhatsApp business, automate conversations, and grow your business with DeenX WA.",
  points: [
    { icon: Zap, title: "Powerful Automation" },
    { icon: BarChart3, title: "Track Performance" },
    { icon: Users, title: "Grow Your Business" },
  ],
};

const inputCls =
  "h-12 w-full rounded-xl border border-line bg-white pl-11 pr-3 text-[15px] text-ink outline-none transition placeholder:text-slate-400 focus:border-brand focus:ring-2 focus:ring-brand/20 aria-[invalid=true]:border-red-400 autofill:shadow-[inset_0_0_0_1000px_#fff]";

export default function LoginPage() {
  const { login } = useAuth();
  const [error, setError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({ resolver: zodResolver(loginSchema) });

  const onSubmit = async (values: LoginFormValues) => {
    setError(null);
    try {
      await login(values);
    } catch (err) {
      setError(extractErrorMessage(err, "Unable to sign in. Please try again."));
    }
  };

  return (
    <AuthLayout
      title="Welcome Back"
      description="Sign in to your DeenX WA account"
      panel={LOGIN_PANEL}
      cardIcon={User}
      footer={
        <>
          <div className="mb-5 flex items-center gap-3 text-xs font-medium uppercase tracking-wider text-slate-400" aria-hidden="true">
            <span className="h-px flex-1 bg-line" /> or <span className="h-px flex-1 bg-line" />
          </div>
          Don&apos;t have an account?{" "}
          <Link href="/demo" className="font-semibold text-brand hover:text-brand-dark hover:underline">
            Book a free demo
          </Link>
        </>
      }
    >
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        {error && (
          <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700">
            {error}
          </p>
        )}

        <div>
          <label htmlFor="email" className="mb-1.5 block text-sm font-semibold text-ink">Email Address <span className="text-red-500" aria-hidden="true">*</span></label>
          <div className="relative">
            <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-slate-400" aria-hidden="true" />
            <input
              id="email"
              type="email"
              autoComplete="email"
              placeholder="Enter your email address"
              aria-invalid={Boolean(errors.email)}
              aria-describedby={errors.email ? "email-error" : undefined}
              className={inputCls}
              {...register("email")}
            />
          </div>
          {errors.email && <p id="email-error" className="mt-1 text-xs font-medium text-red-600">{errors.email.message}</p>}
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <label htmlFor="password" className="text-sm font-semibold text-ink">Password <span className="text-red-500" aria-hidden="true">*</span></label>
            <Link href="/forgot-password" className="text-sm font-semibold text-brand hover:text-brand-dark hover:underline">
              Forgot password?
            </Link>
          </div>
          <div className="relative">
            <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-slate-400" aria-hidden="true" />
            <input
              id="password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              placeholder="Enter your password"
              aria-invalid={Boolean(errors.password)}
              aria-describedby={errors.password ? "password-error" : undefined}
              className={cn(inputCls, "pr-11")}
              {...register("password")}
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? "Hide password" : "Show password"}
              aria-pressed={showPassword}
              className="absolute right-2 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-md text-slate-500 transition hover:bg-surface hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
          {errors.password && <p id="password-error" className="mt-1 text-xs font-medium text-red-600">{errors.password.message}</p>}
        </div>

        <button
          type="submit"
          disabled={isSubmitting}
          className="!mt-6 inline-flex h-12 w-full items-center justify-center gap-2.5 rounded-xl bg-gradient-to-r from-brand to-[#0BB877] text-base font-semibold text-white shadow-[0_12px_24px_-10px_rgba(8,166,106,0.6)] transition hover:from-brand-dark hover:to-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-70"
        >
          {!isSubmitting && <LogIn className="h-5 w-5" aria-hidden="true" />}
          {isSubmitting ? "Signing in..." : "Sign In"}
          {!isSubmitting && <ArrowRight className="h-4 w-4" aria-hidden="true" />}
        </button>
      </form>
    </AuthLayout>
  );
}
