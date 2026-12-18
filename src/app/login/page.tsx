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
    <div className="min-h-screen bg-[#ECEEF2] flex items-center justify-center p-4">
      <div className="bg-white rounded-[4px] shadow-xl max-w-md w-full p-6 space-y-5 border border-[#D4D8DF] border-t-4 border-t-[#19B250]">
        <div className="text-center space-y-1.5">
          <div className="w-14 h-14 rounded-[4px] bg-[#19B250] text-white font-black text-2xl flex items-center justify-center mx-auto shadow-xs">
            سهل
          </div>
          <h1 className="text-xl font-black text-slate-900">سهل السحابي لإدارة الأعمال | Joe Store</h1>
          <p className="text-xs text-slate-500 font-bold">نظام إدارة المخازن والمبيعات والمحاسبة والتزامن اللحظي</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="block text-xs font-extrabold text-slate-700 mb-1">اسم المستخدم</label>
            <div className="relative">
              <User className="w-4 h-4 text-slate-400 absolute right-3 top-2.5" />
              <input
                type="text"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="admin / sheikh / moanes / ali"
                className="sahl-input w-full pr-9 pl-3 py-2 text-sm font-bold"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-extrabold text-slate-700 mb-1">كلمة السر أو رمز PIN</label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute right-3 top-2.5" />
              <input
                type="password"
                required
                value={secret}
                onChange={(e) => setSecret(e.target.value)}
                placeholder="••••••••"
                className="sahl-input w-full pr-9 pl-3 py-2 text-sm font-bold"
              />
            </div>
          </div>

          {error && (
            <div className="bg-red-50 border border-red-300 text-red-700 text-xs font-bold px-3 py-2 rounded-[2px]">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-2.5 sahl-btn-green text-sm disabled:opacity-60"
          >
            {submitting ? "جاري التحقق..." : "دخول للنظام"}
          </button>
        </form>

        <div className="bg-[#F5F6F8] rounded-[3px] p-3 border border-[#D4D8DF] space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
            <ShieldCheck className="w-4 h-4 text-[#19B250]" />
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
                className="sahl-tile text-right px-2.5 py-1.5 text-[11px] hover:border-[#19B250]"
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
