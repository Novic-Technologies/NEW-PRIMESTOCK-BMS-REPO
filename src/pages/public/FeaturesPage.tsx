import React from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  BarChart3,
  Bot,
  Building2,
  CheckCircle2,
  CreditCard,
  FileSpreadsheet,
  FileText,
  Receipt,
  ShieldCheck,
  Smartphone,
  WifiOff,
} from 'lucide-react';
import { PrimeStockLogo } from '../../components/shared/PrimeStockLogo';
import { ThemeToggleButton } from '../../components/shared/ThemeToggleButton';
import { DEFAULT_PLATFORM_PLANS_CONFIG, PLAN_ORDER } from '../../utils/platformPlans';
import { formatUGX } from '../../utils/format';

const CORE_MODULES = [
  {
    icon: WifiOff,
    title: 'Offline-First POS & Barcode Checkout',
    description:
      'Ring up retail and wholesale sales smoothly even when internet drops. IndexedDB persistence queues receipts locally and syncs automatically once reconnected.',
  },
  {
    icon: Building2,
    title: 'Multi-Branch Stock & FEFO Expiry Control',
    description:
      'Track stock across branches in real time with First-Expired-First-Out batch alerts, inter-branch transfers, low-stock thresholds, and supplier purchase orders.',
  },
  {
    icon: Receipt,
    title: 'URA EFRIS VAT & Thermal Receipt Ready',
    description:
      'Built around Ugandan tax rules with configurable VAT inclusive or exclusive pricing, EFRIS invoice tracking, TIN records, and 58mm/80mm printable receipts.',
  },
  {
    icon: Smartphone,
    title: 'MTN MoMo, Airtel Money & Card Billing',
    description:
      'Accept split payments at checkout and process automated workspace renewals via MTN Mobile Money, Airtel Money, Flutterwave, or Pesapal.',
  },
  {
    icon: FileSpreadsheet,
    title: 'Uganda PAYE, NSSF & LST Payroll',
    description:
      'Run monthly payroll automatically using URA PAYE tax brackets, 5% employee and 10% employer NSSF contributions, and Local Service Tax schedules.',
  },
  {
    icon: Bot,
    title: 'AI Business Copilot & Margin Analytics',
    description:
      'Ask questions about daily profit, slow-moving stock, cash-flow risk, and restock priorities, plus import supplier catalogs directly from PDFs or Excel.',
  },
];

const FAQS = [
  {
    q: 'What is PRIMESTOCK BMS UG?',
    a: 'PRIMESTOCK BMS UG (primestockug.com) is an offline-first Ugandan Business Management System and Point of Sale platform combining sales, multi-branch inventory, supplier purchasing, PAYE/NSSF payroll, accounting, and URA tax readiness in one workspace.',
  },
  {
    q: 'Does PrimeStock work without constant internet?',
    a: 'Yes. The POS checkout, product lookup, and local workspace data run offline-first on desktop, tablet, and mobile browsers (installable as a PWA) and sync automatically when internet returns.',
  },
  {
    q: 'How long is the free trial and how much do plans cost?',
    a: `New businesses get a full ${DEFAULT_PLATFORM_PLANS_CONFIG.trialDays}-day free trial. Paid plans in UGX start from Micro (${formatUGX(
      DEFAULT_PLATFORM_PLANS_CONFIG.tiers.micro.monthlyPriceUgx
    )}/month) up to Starter, Business, and Enterprise tiers for multi-branch operations.`,
  },
  {
    q: 'Does PrimeStock support Ugandan taxes, PAYE, and NSSF?',
    a: 'Yes. PrimeStock includes configurable VAT computation, URA EFRIS invoice fields, and built-in Uganda PAYE and NSSF (5% / 10%) payroll deduction calculations.',
  },
  {
    q: 'Who builds and maintains PRIMESTOCK BMS UG?',
    a: 'PRIMESTOCK BMS UG is engineered and supported by Novic Technologies LTD in the Republic of Uganda (support@primestockug.com).',
  },
];

const INDUSTRIES_SERVED = [
  {
    name: 'Retail Shops, Supermarkets & Mini-Marts',
    keywords: 'Barcode counter till, split Cash/MoMo payments, shift cash drops, 58mm/80mm thermal receipts.',
  },
  {
    name: 'Pharmacies, Clinics & Agro-Vet Stores',
    keywords: 'FEFO batch & expiry warnings, lot-level stock tracking, supplier GRN verification.',
  },
  {
    name: 'Hardware, Auto Spares & Electronics',
    keywords: 'SKU lookup, wholesale vs retail pricing tiers, customer credit limits & debt follow-up.',
  },
  {
    name: 'Wholesalers, Boutiques & Multi-Branch Chains',
    keywords: 'Inter-branch in-transit transfers, branch profit comparison, Smart PDF/Excel stock import.',
  },
];

export default function FeaturesPage() {
  const trialDays = DEFAULT_PLATFORM_PLANS_CONFIG.trialDays;

  return (
    <div className="min-h-screen bg-canvas text-text-primary">
      <header className="sticky top-0 z-30 border-b border-border bg-surface/90 backdrop-blur-md">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <Link to="/login" className="shrink-0">
            <PrimeStockLogo size="md" showTagline />
          </Link>
          <nav className="flex items-center gap-2 sm:gap-3">
            <a
              href="#modules"
              className="hidden sm:inline-block px-3 py-1.5 text-sm font-medium text-text-secondary hover:text-primary transition-colors"
            >
              Modules
            </a>
            <a
              href="#pricing"
              className="hidden sm:inline-block px-3 py-1.5 text-sm font-medium text-text-secondary hover:text-primary transition-colors"
            >
              Pricing
            </a>
            <a
              href="#faq"
              className="hidden md:inline-block px-3 py-1.5 text-sm font-medium text-text-secondary hover:text-primary transition-colors"
            >
              FAQ
            </a>
            <ThemeToggleButton compact />
            <Link
              to="/login"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary text-white text-sm font-semibold hover:bg-primary-light transition-colors shadow-sm"
            >
              Sign In
              <ArrowRight size={15} />
            </Link>
          </nav>
        </div>
      </header>

      <main>
        {/* Hero */}
        <section className="bg-[#0B1F3A] text-white py-14 sm:py-20 px-4 sm:px-6 relative overflow-hidden">
          <div className="max-w-5xl mx-auto relative z-10 text-center">
            <p className="inline-block px-3 py-1 rounded-md bg-white/10 text-teal-300 text-xs font-bold tracking-wider uppercase mb-5">
              Built for Ugandan Retail, Wholesale &amp; Pharmacy Businesses
            </p>
            <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight leading-tight text-balance">
              PRIMESTOCK BMS UG — Offline-First POS, Inventory &amp; URA EFRIS Software
            </h1>
            <p className="mt-5 text-base sm:text-lg text-slate-300 max-w-3xl mx-auto leading-relaxed">
              Manage counter sales, multi-branch stock transfers, batch expiry, supplier purchase
              orders, MTN &amp; Airtel Mobile Money billing, and Uganda PAYE/NSSF payroll in one fast
              cloud workspace.
            </p>
            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              <Link
                to="/login"
                className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-teal-600 hover:bg-teal-500 text-white font-semibold text-sm transition-colors shadow-lg"
              >
                Start {trialDays}-Day Free Trial
                <ArrowRight size={16} />
              </Link>
              <a
                href="/PrimeStock-BMS-System-Guide.pdf"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-5 py-3 rounded-lg border border-white/25 bg-white/5 hover:bg-white/10 text-white font-semibold text-sm transition-colors"
              >
                <FileText size={16} />
                Download System Guide (PDF)
              </a>
            </div>
          </div>
        </section>

        {/* Core Modules */}
        <section id="modules" className="max-w-6xl mx-auto px-4 sm:px-6 py-14 sm:py-16">
          <div className="max-w-2xl mb-10">
            <h2 className="text-2xl sm:text-3xl font-bold text-primary">
              Complete Business Operations in One Platform
            </h2>
            <p className="mt-2 text-text-secondary">
              Designed by Novic Technologies LTD for Ugandan retail stores, supermarkets,
              pharmacies, hardware shops, boutiques, and multi-branch wholesale distributors.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {CORE_MODULES.map((mod) => {
              const Icon = mod.icon;
              return (
                <article
                  key={mod.title}
                  className="bg-surface border border-border rounded-xl p-6 shadow-soft flex flex-col gap-3"
                >
                  <div className="w-10 h-10 rounded-lg bg-primary/10 text-primary flex items-center justify-center">
                    <Icon size={20} />
                  </div>
                  <h3 className="text-lg font-bold text-primary">{mod.title}</h3>
                  <p className="text-sm text-text-secondary leading-relaxed">{mod.description}</p>
                </article>
              );
            })}
          </div>

          <div className="mt-12 rounded-2xl border border-border bg-surface p-6 sm:p-8 shadow-soft">
            <h3 className="text-xl font-bold text-primary">
              Built for Every Ugandan Business Size — From Single Shop Counters to Multi-Branch Teams
            </h3>
            <p className="mt-2 text-sm text-text-secondary">
              Operating across Kampala, Wakiso, Entebbe, Jinja, Mbarara, Gulu, Mbale, Lira, and East Africa.
            </p>
            <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
              {INDUSTRIES_SERVED.map((ind) => (
                <div key={ind.name} className="rounded-xl border border-border bg-canvas p-4">
                  <h4 className="text-sm font-bold text-primary">{ind.name}</h4>
                  <p className="mt-1 text-xs text-text-secondary leading-relaxed">{ind.keywords}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Pricing */}
        <section id="pricing" className="bg-surface border-y border-border py-14 sm:py-16 px-4 sm:px-6">
          <div className="max-w-6xl mx-auto">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-10">
              <div>
                <h2 className="text-2xl sm:text-3xl font-bold text-primary">
                  Transparent UGX Pricing Plans
                </h2>
                <p className="mt-2 text-text-secondary">
                  Start with a free {trialDays}-day trial. Upgrade anytime via Mobile Money or card.
                </p>
              </div>
              <div className="inline-flex items-center gap-2 text-xs font-semibold text-accent">
                <CreditCard size={16} />
                <span>MTN MoMo • Airtel Money • Visa / Mastercard</span>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
              {PLAN_ORDER.map((planKey) => {
                const tier = DEFAULT_PLATFORM_PLANS_CONFIG.tiers[planKey];
                const isPopular = planKey === 'business';
                return (
                  <div
                    key={tier.id}
                    className={`rounded-xl p-6 border flex flex-col justify-between ${
                      isPopular
                        ? 'border-accent bg-accent/[0.04] ring-1 ring-accent/30'
                        : 'border-border bg-canvas'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-lg font-bold text-primary">{tier.name}</h3>
                        {isPopular && (
                          <span className="px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide rounded bg-accent text-white">
                            Popular
                          </span>
                        )}
                      </div>
                      <p className="mt-3 text-2xl font-extrabold text-primary tabular-nums">
                        {formatUGX(tier.monthlyPriceUgx)}
                        <span className="text-xs font-medium text-text-muted"> / month</span>
                      </p>
                      <ul className="mt-5 space-y-2.5 text-sm text-text-secondary">
                        {tier.highlights.slice(0, 5).map((item) => (
                          <li key={item} className="flex items-start gap-2">
                            <CheckCircle2 size={15} className="text-accent shrink-0 mt-0.5" />
                            <span>{item}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <Link
                      to="/login"
                      className="mt-6 w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg bg-primary hover:bg-primary-light text-white text-sm font-semibold transition-colors"
                    >
                      Try {tier.name}
                      <ArrowRight size={14} />
                    </Link>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* FAQ */}
        <section id="faq" className="max-w-4xl mx-auto px-4 sm:px-6 py-14 sm:py-16">
          <div className="text-center mb-10">
            <h2 className="text-2xl sm:text-3xl font-bold text-primary">
              Frequently Asked Questions
            </h2>
            <p className="mt-2 text-text-secondary">
              Key answers for business owners evaluating PRIMESTOCK BMS UG.
            </p>
          </div>
          <div className="space-y-4">
            {FAQS.map((item) => (
              <div key={item.q} className="bg-surface border border-border rounded-xl p-5 shadow-soft">
                <h3 className="text-base font-bold text-primary">{item.q}</h3>
                <p className="mt-2 text-sm text-text-secondary leading-relaxed">{item.a}</p>
              </div>
            ))}
          </div>
        </section>
      </main>

      <footer className="border-t border-border bg-surface py-8 px-4 sm:px-6">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-text-secondary">
          <div className="flex items-center gap-2">
            <ShieldCheck size={15} className="text-accent" />
            <span>
              PRIMESTOCK BMS UG • Built &amp; managed by Novic Technologies LTD • Uganda Data Protection Act, 2019
            </span>
          </div>
          <div className="flex items-center gap-4">
            <a href="mailto:support@primestockug.com" className="hover:text-primary transition-colors">
              support@primestockug.com
            </a>
            <Link to="/login" className="font-semibold text-primary hover:text-accent transition-colors">
              Sign In / Register
            </Link>
            <span className="inline-flex items-center gap-1">
              <BarChart3 size={13} />
              primestockug.com
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
}
