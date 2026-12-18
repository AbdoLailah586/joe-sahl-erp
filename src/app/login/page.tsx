"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { useErp } from "@/context/ErpContext";
import { Lock, User, ShieldCheck } from "lucide-react";

export default function LoginPage() {
  const router = useRouter();
  const { refreshSessionAndData, beep } = useErp();
  const [username, setUsername] = useState("admin");
  const [secret, setSecret] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      let res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password: secret }),
      });
      if (!res.ok && secret.length <= 6) {
        res = await fetch("/api/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ username, pinCode: secret }),
        });
      }
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setError(d.error || "بيانات الدخول غير صحيحة");
        beep("error");
        return;
      }
      beep("save");
      await refreshSessionAndData(true);
      router.push("/");
      router.refresh();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-blue-950 to-slate-900 flex items-center justify-center p-4">
      <div className="bg-white rounded-3xl shadow-2xl max-w-md w-full p-7 space-y-6 border border-slate-200">
        <div className="text-center space-y-2">
          <div className="w-14 h-14 rounded-2xl bg-blue-700 text-white font-black text-2xl flex items-center justify-center mx-auto shadow-lg shadow-blue-700/30">
            سهل
          </div>
          <h1 className="text-2xl font-extrabold text-slate-900">سهل السحابي | Joe Store ERP</h1>
          <p className="text-xs text-slate-500">نظام إدارة المخازن والمبيعات والمحاسبة والتزامن اللحظي</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">اسم المستخدم</label>
            <div className="relative">
              <User className="w-4 h-4 text-slate-400 absolute right-3 top-3" />
              <input
                type="text"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="admin / sheikh / moanes / ali"
                className="w-full pr-10 pl-3 py-2.5 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-blue-600 focus:border-blue-600 outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">كلمة السر أو رمز PIN</label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute right-3 top-3" />
              <input
                type="password"
                required
                value={secret}
                onChange={(e) => setSecret(e.target.value)}
                placeholder="••••••••"
                className="w-full pr-10 pl-3 py-2.5 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-blue-600 focus:border-blue-600 outline-none"
              />
            </div>
          </div>

          {error && (
            <div className="bg-red-50 border border-red-200 text-red-700 text-xs font-bold px-3 py-2.5 rounded-xl">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-3 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-bold text-sm shadow-lg shadow-blue-700/20 disabled:opacity-60 transition"
          >
            {submitting ? "جاري التحقق..." : "دخول للنظام"}
          </button>
        </form>

        <div className="bg-slate-50 rounded-2xl p-3.5 border border-slate-200 space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            <span>حسابات مبدئية جاهزة للتجربة والمعاينة:</span>
          </div>
          <div className="grid grid-cols-2 gap-1.5 text-[11px]">
            {[
              { u: "admin", p: "admin123", label: "مدير كامل (admin)" },
              { u: "sheikh", p: "123456", label: "الشيخ - كاشير (123456)" },
              { u: "moanes", p: "123456", label: "مؤنس - Scan (123456)" },
              { u: "ali", p: "123456", label: "أ. علي - محاسب (123456)" },
            ].map((acc) => (
              <button
                key={acc.u}
                type="button"
                onClick={() => {
                  setUsername(acc.u);
                  setSecret(acc.p);
                }}
                className="text-right px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 hover:border-blue-400 hover:text-blue-700 font-semibold transition"
              >
                {acc.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
