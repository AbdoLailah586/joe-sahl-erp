"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { useErp } from "@/context/ErpContext";
import { Lock, User, ShieldCheck, Globe } from "lucide-react";

const PRESET_ACCOUNTS = [
  { u: "admin", p: "admin123", label: "مدير النظام", sub: "صلاحيات كاملة" },
  { u: "sheikh", p: "123456", label: "الشيخ (كاشير)", sub: "نقطة البيع والعملاء" },
  { u: "moanes", p: "123456", label: "مؤنس (Scan)", sub: "بائع صالة ومرتجعات" },
  { u: "ali", p: "123456", label: "أ. علي (محاسب)", sub: "حسابات وتقارير ومراجعة" },
];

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
    <div className="min-h-screen bg-[#ECEEF0] flex flex-col justify-between select-none">
      {/* Top Sahl Signature Emerald Banner (matching real Sahl login screen) */}
      <header className="bg-[#1AB353] text-white py-5 px-6 shadow-sm border-b-4 border-[#149643]">
        <div className="max-w-3xl mx-auto flex flex-col items-center text-center gap-1">
          <div className="flex items-center gap-2.5">
            <svg viewBox="0 0 64 64" className="w-11 h-11 text-white" fill="none" stroke="currentColor" strokeWidth="2.8">
              <path d="M10 12h10l6 30h26" strokeLinecap="round" strokeLinejoin="round" />
              <circle cx="28" cy="48" r="4" fill="currentColor" />
              <rect x="30" y="12" width="12" height="12" rx="1.5" />
              <rect x="44" y="12" width="12" height="12" rx="1.5" />
              <rect x="30" y="26" width="12" height="12" rx="1.5" />
              <rect x="44" y="26" width="12" height="12" rx="1.5" />
            </svg>
            <span className="text-3xl font-black tracking-tight">أهلا وسهلاً</span>
          </div>
          <p className="text-xs sm:text-sm font-bold text-white/95">
            سهل السحابي لإدارة الأعمال والمحلات والمخازن — متزامن لحظياً مع Joe Store
          </p>
        </div>
      </header>

      {/* Center DevExpress-Style Login Form */}
      <main className="flex-1 flex items-center justify-center p-4">
        <div className="w-full max-w-2xl space-y-3">
          <form onSubmit={handleSubmit} className="grid grid-cols-1 md:grid-cols-12 gap-3 items-stretch">
            {/* Right Side: User Listbox + Credentials */}
            <div className="md:col-span-8 bg-white border border-[#CFD5DE] rounded-[3px] p-3.5 space-y-3 shadow-xs">
              <div className="space-y-1.5">
                <label className="text-xs font-extrabold text-slate-700 flex items-center justify-between">
                  <span>اسم المستخدم</span>
                  <span className="text-[11px] font-bold text-slate-400">اختر من القائمة أو اكتب يدوياً</span>
                </label>

                {/* Sahl Account Listbox */}
                <div className="border border-[#CFD5DE] rounded-[2px] overflow-hidden divide-y divide-slate-100">
                  {PRESET_ACCOUNTS.map((acc) => {
                    const selected = username === acc.u;
                    return (
                      <button
                        key={acc.u}
                        type="button"
                        onClick={() => {
                          setUsername(acc.u);
                          setSecret(acc.p);
                          setError("");
                        }}
                        className={`w-full px-3 py-2 flex items-center justify-between text-right transition ${
                          selected
                            ? "bg-[#23C25B] text-white font-extrabold"
                            : "bg-white hover:bg-[#EAF8EF] text-slate-800 font-bold"
                        }`}
                      >
                        <span className="text-sm">{acc.label}</span>
                        <span className={`text-[11px] ${selected ? "text-white/90" : "text-slate-500"}`}>
                          @{acc.u} · {acc.sub}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="relative pt-1">
                  <User className="w-4 h-4 text-slate-400 absolute right-3 top-3.5" />
                  <input
                    type="text"
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="اسم المستخدم (admin / sheikh / moanes / ali)"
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
                <div className="bg-rose-50 border border-rose-300 text-rose-700 text-xs font-extrabold px-3 py-2 rounded-[2px]">
                  {error}
                </div>
              )}
            </div>

            {/* Left Side: Giant Sahl Yellow Padlock Login Button */}
            <div className="md:col-span-4 flex flex-col">
              <button
                type="submit"
                disabled={submitting}
                className="flex-1 min-h-[140px] bg-[#F5D23B] hover:bg-[#E7BE1E] active:translate-y-px border border-[#D8B41D] rounded-[3px] shadow-sm flex flex-col items-center justify-center gap-2 p-4 text-slate-950 transition disabled:opacity-60"
              >
                <div className="w-14 h-14 rounded-full bg-slate-950/10 flex items-center justify-center">
                  <Lock className="w-8 h-8 text-slate-950 stroke-[2.3]" />
                </div>
                <span className="text-base font-black">
                  {submitting ? "جاري التحقق..." : "دخول النظام"}
                </span>
                <span className="text-[11px] font-bold text-slate-800">ENTER للبدء</span>
              </button>
            </div>
          </form>

          {/* Yellow Sahl Tip Banner */}
          <div className="bg-[#FDF1C6] border border-[#E6CF77] rounded-[3px] px-4 py-2 text-center text-xs font-bold text-amber-950 flex flex-wrap items-center justify-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#169F47]" />
            <span>اضغط على أي حساب من القائمة أعلاه للملء التلقائي ثم اضغط &quot;دخول النظام&quot;</span>
          </div>
        </div>
      </main>

      {/* Bottom Sahl Green Utility Footer Bar */}
      <footer className="bg-[#1AB353] border-t-4 border-[#149643] text-white py-2.5 px-4 text-xs font-bold">
        <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Globe className="w-4 h-4" />
            <span>Joe Sahl ERP · إصدار سحابي متكامل (أوفلاين + مزامنة المتجر)</span>
          </div>
          <span className="px-2.5 py-0.5 bg-white/15 rounded-[2px] text-[11px]">العربية · RTL Desktop Edition</span>
        </div>
      </footer>
    </div>
  );
}
