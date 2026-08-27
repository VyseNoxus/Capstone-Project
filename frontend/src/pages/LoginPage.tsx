import React, { useState } from 'react';
import { ShieldCheck, Lock, Mail, ArrowRight, Sparkles, AlertCircle } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { UserRole } from '../types';

export const LoginPage: React.FC = () => {
  const { login, switchRoleForDemo } = useAuth();
  const [email, setEmail] = useState('admin@grc.local');
  const [password, setPassword] = useState('Password123!');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setIsLoading(true);
      setError(null);
      await login(email, password);
    } catch (err: any) {
      setError(err.message || 'Login failed');
    } finally {
      setIsLoading(false);
    }
  };

  const handleQuickPersona = async (role: UserRole) => {
    try {
      setIsLoading(true);
      setError(null);
      await switchRoleForDemo(role);
    } catch (err: any) {
      setError(err.message || 'Login failed');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-grc-950 flex flex-col justify-center py-12 sm:px-6 lg:px-8 relative overflow-hidden">
      {/* Background Glows */}
      <div className="absolute top-1/4 left-1/2 -translate-x-1/2 w-[600px] h-[600px] bg-brand-600/10 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute bottom-10 right-10 w-[400px] h-[400px] bg-indigo-600/10 rounded-full blur-3xl pointer-events-none" />

      <div className="sm:mx-auto sm:w-full sm:max-w-md relative z-10">
        <div className="flex justify-center">
          <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-brand-500 to-indigo-600 flex items-center justify-center shadow-xl shadow-brand-500/25 ring-1 ring-white/20">
            <ShieldCheck className="w-8 h-8 text-white" />
          </div>
        </div>
        <h2 className="mt-4 text-center text-2xl font-extrabold text-white tracking-tight">
          Cybersecurity GRC Platform
        </h2>
        <p className="mt-1 text-center text-xs text-grc-400">
          Enterprise Governance, Risk Management & Regulatory Compliance
        </p>
      </div>

      <div className="mt-8 sm:mx-auto sm:w-full sm:max-w-md relative z-10 px-4">
        <div className="bg-grc-900/80 backdrop-blur-xl border border-grc-700/80 py-8 px-6 shadow-2xl rounded-3xl sm:px-10 space-y-6">
          {error && (
            <div className="p-3.5 rounded-xl bg-rose-950/40 border border-rose-800 text-rose-300 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <form className="space-y-4" onSubmit={handleSubmit}>
            <div>
              <label className="block text-xs font-semibold text-grc-300 uppercase tracking-wider mb-1.5">
                Corporate Email
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-grc-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full pl-10 pr-4 py-2.5 bg-grc-800 border border-grc-700 rounded-xl text-sm text-white focus:outline-none focus:border-brand-500 focus:ring-1 focus:ring-brand-500 transition-all"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-grc-300 uppercase tracking-wider mb-1.5">
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-grc-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full pl-10 pr-4 py-2.5 bg-grc-800 border border-grc-700 rounded-xl text-sm text-white focus:outline-none focus:border-brand-500 focus:ring-1 focus:ring-brand-500 transition-all"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className="w-full mt-2 py-3 px-4 rounded-xl bg-brand-600 hover:bg-brand-500 text-white font-semibold text-sm flex items-center justify-center gap-2 shadow-lg shadow-brand-600/25 transition-all disabled:opacity-50"
            >
              {isLoading ? 'Authenticating...' : 'Sign In to GRC Platform'}
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>

          {/* 1-Click Demo Personas */}
          <div className="pt-4 border-t border-grc-700/80">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-grc-300 uppercase tracking-wider mb-3">
              <Sparkles className="w-3.5 h-3.5 text-amber-400" />
              1-Click Demo Evaluation Personas
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleQuickPersona('admin')}
                className="p-2.5 rounded-xl bg-grc-800/80 border border-grc-700/80 text-left hover:border-rose-500/50 hover:bg-grc-800 transition-all group"
              >
                <div className="font-semibold text-xs text-white group-hover:text-rose-400">👑 Administrator</div>
                <div className="text-[10px] text-grc-400">CISO / Full Access</div>
              </button>

              <button
                type="button"
                onClick={() => handleQuickPersona('grc_user')}
                className="p-2.5 rounded-xl bg-grc-800/80 border border-grc-700/80 text-left hover:border-blue-500/50 hover:bg-grc-800 transition-all group"
              >
                <div className="font-semibold text-xs text-white group-hover:text-blue-400">🛡️ GRC Manager</div>
                <div className="text-[10px] text-grc-400">Governance & Risk Lead</div>
              </button>

              <button
                type="button"
                onClick={() => handleQuickPersona('bu_user')}
                className="p-2.5 rounded-xl bg-grc-800/80 border border-grc-700/80 text-left hover:border-emerald-500/50 hover:bg-grc-800 transition-all group"
              >
                <div className="font-semibold text-xs text-white group-hover:text-emerald-400">💻 BU Lead</div>
                <div className="text-[10px] text-grc-400">DevOps / Cloud Architect</div>
              </button>

              <button
                type="button"
                onClick={() => handleQuickPersona('viewer')}
                className="p-2.5 rounded-xl bg-grc-800/80 border border-grc-700/80 text-left hover:border-purple-500/50 hover:bg-grc-800 transition-all group"
              >
                <div className="font-semibold text-xs text-white group-hover:text-purple-400">🔍 Lead Auditor</div>
                <div className="text-[10px] text-grc-400">Read-Only Oversight</div>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
