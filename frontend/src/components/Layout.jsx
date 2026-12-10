import { Link, useLocation } from 'react-router-dom';
import { Activity, ChevronRight, GitBranch, Radar, SlidersHorizontal } from 'lucide-react';
import { cn } from '../lib/utils.js';

const navigation = [
  { name: 'Run demo', shortName: 'Demo', href: '/', icon: Activity },
  { name: 'Graph AI', shortName: 'Graph AI', href: '/graph-evaluation', icon: GitBranch },
  { name: 'Model metrics', shortName: 'Model metrics', href: '/model-metrics', icon: SlidersHorizontal },
];

export function Layout({ children }) {
  const location = useLocation();
  const isActive = (item) => location.pathname === item.href || (item.href === '/graph-evaluation' && location.pathname === '/graph-evaluation') || (item.href === '/model-metrics' && ['/models', '/metrics'].includes(location.pathname));
  const currentPage = navigation.find(isActive)?.name || (location.pathname.startsWith('/report/') ? 'Investigation report' : 'Investigation archive');

  return (
    <div className="min-h-screen bg-transparent text-slate-900">
      <aside className="fixed inset-y-0 left-0 z-50 hidden w-64 border-r border-white/[0.07] bg-[#0b0d12] md:block">
        <div className="flex h-full flex-col px-4 py-5">
          <Link to="/" className="group flex items-center gap-3 rounded-xl px-2 py-2">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-white/[0.07] text-white shadow-lg shadow-black/20 transition group-hover:-translate-y-0.5 group-hover:bg-white/[0.11]"><Radar className="h-5 w-5" /></span>
            <span><strong className="block text-sm tracking-[.16em] text-white">CYRAXI</strong><span className="mt-0.5 block text-xs text-slate-400">Phishing intelligence</span></span>
          </Link>
          <div className="mt-10 px-3 text-[10px] font-bold uppercase tracking-[0.16em] text-slate-500">Workspace</div>
          <nav className="mt-3 space-y-1.5">
            {navigation.map((item) => <Link key={item.href} to={item.href} className={cn('group flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium transition-all duration-200', isActive(item) ? 'bg-white/[0.10] text-white shadow-[inset_3px_0_0_#818cf8] shadow-lg shadow-black/10' : 'text-slate-400 hover:bg-white/[0.05] hover:text-white')}>
              <item.icon className={cn('h-[18px] w-[18px] transition-colors', isActive(item) ? 'text-indigo-300' : 'text-slate-500 group-hover:text-slate-300')} />{item.name}
              {isActive(item) && <ChevronRight className="ml-auto h-4 w-4 text-indigo-300" />}
            </Link>)}
          </nav>
    
          <p className="px-2 pt-4 text-[10px] uppercase tracking-widest text-slate-600">CYRAXI · Capstone project</p>
        </div>
      </aside>

      <header className="sticky top-0 z-40 border-b border-slate-200/80 bg-white/95 backdrop-blur-xl md:hidden">
        <div className="flex items-center gap-2 px-4 py-3"><span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#111827] text-white"><Radar className="h-4 w-4" /></span><strong className="text-xs tracking-[.16em]">CYRAXI</strong><span className="ml-auto text-xs text-slate-500">Research prototype</span></div>
        <nav className="flex gap-1 overflow-x-auto px-3 pb-2">{navigation.map((item) => <Link key={item.href} to={item.href} className={cn('flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium transition', isActive(item) ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100')}><item.icon className="h-4 w-4" /><span>{item.shortName}</span></Link>)}</nav>
      </header>

      <div className="hidden h-14 items-center justify-between border-b border-slate-200/80 bg-white/80 px-8 backdrop-blur-xl md:ml-64 md:flex">
        <div className="text-sm text-slate-400">Workspace <span className="mx-2 text-slate-300">/</span><span className="font-semibold text-slate-800">{currentPage}</span></div>
        <span className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 shadow-sm"><span className="h-2 w-2 rounded-full bg-indigo-500 shadow-[0_0_0_3px_rgba(99,102,241,.12)]" />Offline sample available</span>
      </div>
      <main className="md:ml-64">{children}</main>
    </div>
  );
}
