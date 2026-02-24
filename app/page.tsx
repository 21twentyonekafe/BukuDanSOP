"use client";
import { useState, useEffect, useRef, useCallback } from "react";
import Image from "next/image";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { supabase } from "../lib/supabase";

// ═══════════════════════════════════════════════════════════════
// TYPES
// ═══════════════════════════════════════════════════════════════
type Category    = { id: number; name: string };
type SubCategory = { id: number; category_id: number; name: string };
type Menu = {
  id: number; sub_category_id: number; name: string;
  serve_type: string | null; size: string | null; price: number;
  sop_text: string; version: number; image_url: string | null; emoji: string | null;
  ingredients: string | null; notes: string | null; variants: string | null;
};
type VariantRow  = { name: string; takaran: string };
type GeneralSop  = { id: number; title: string; content: string; icon?: string };
type AuditLog    = {
  id: number; action_type: string; menu_id: number | null;
  old_data: Record<string, unknown> | null;
  new_data: Record<string, unknown> | null;
  created_at: string;
};
type Tab       = "home" | "sop" | "add";
type ToastKind = "success" | "error" | "warning" | "loading";
type ToastItem = { id: number; kind: ToastKind; msg: string };

// ═══════════════════════════════════════════════════════════════
// CONSTANTS
// ═══════════════════════════════════════════════════════════════
const ADMIN_PIN      = "21";
const MENUS_PER_PAGE = 15;
const MAX_FILE_MB    = 5;
const MAX_FILE_BYTES = MAX_FILE_MB * 1024 * 1024;
const ALLOWED_TYPES  = ["image/jpeg","image/png","image/webp","image/gif"];

// ═══════════════════════════════════════════════════════════════
// HELPERS
// ═══════════════════════════════════════════════════════════════
const BEVERAGE_KEYWORDS = [
  "coffee","kopi","non-coffee","beverage","minuman","drink",
  "tea","teh","juice","jus","smoothie","milkshake","shake",
  "frappe","mocktail","cocktail","matcha","boba","milk","susu",
];
const isBeverageCategory = (name: string) =>
  !!name && BEVERAGE_KEYWORDS.some(kw => name.toLowerCase().includes(kw));

const formatSopText = (raw: string): string => {
  if (!raw.trim()) return raw;
  return raw.replace(/([^\n])\s*(\d+\.\s)/g, (_,b,m) => `${b}\n${m}`).trim();
};

const validateImage = (file: File): string | null => {
  if (!ALLOWED_TYPES.includes(file.type))
    return `Format tidak didukung. Gunakan JPG, PNG, atau WEBP.`;
  if (file.size > MAX_FILE_BYTES)
    return `File terlalu besar (${(file.size/1024/1024).toFixed(1)} MB). Maks ${MAX_FILE_MB} MB.`;
  return null;
};

// PIN session: simpan timestamp terakhir berhasil di sessionStorage
const PIN_SESSION_KEY = "bp21_pin_unlocked_until";
const PIN_GRACE_MS    = 15 * 60 * 1000; // 15 menit

const isPinUnlocked = (): boolean => {
  try {
    const until = parseInt(sessionStorage.getItem(PIN_SESSION_KEY) || "0", 10);
    return Date.now() < until;
  } catch { return false; }
};

const unlockPin = () => {
  try {
    sessionStorage.setItem(PIN_SESSION_KEY, String(Date.now() + PIN_GRACE_MS));
  } catch { /* ignore */ }
};

const checkPin = (msg = "🔒 Masukkan PIN Admin:"): boolean => {
  if (isPinUnlocked()) return true;   // masih dalam grace period, skip prompt
  const pin = window.prompt(msg);
  if (pin === ADMIN_PIN) { unlockPin(); return true; }
  if (pin !== null) alert("❌ PIN SALAH! Akses ditolak.");
  return false;
};

// Parse variants JSON string → VariantRow[]
const parseVariants = (raw: string | null): VariantRow[] => {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed as VariantRow[];
  } catch { /* fallback below */ }
  return [];
};

// ═══════════════════════════════════════════════════════════════
// MARKDOWN RENDERER  — styled for Coffee/Matcha theme
// ═══════════════════════════════════════════════════════════════
function MdContent({ content, dark }: { content: string; dark: boolean }) {
  const base = dark ? "text-stone-200" : "text-stone-800";
  return (
    <div className={`prose prose-sm max-w-none text-[15px] leading-relaxed ${base}`}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          p: ({ children }) => <p className="mb-2 last:mb-0">{children}</p>,
          strong: ({ children }) => (
            <strong className={`font-bold ${dark ? "text-amber-300" : "text-amber-800"}`}>{children}</strong>
          ),
          em: ({ children }) => <em className="italic opacity-80">{children}</em>,
          ul: ({ children }) => <ul className="list-disc pl-5 mb-2 space-y-1">{children}</ul>,
          ol: ({ children }) => <ol className="list-decimal pl-5 mb-2 space-y-1">{children}</ol>,
          li: ({ children }) => <li className="leading-snug">{children}</li>,
          code: ({ children }) => (
            <code className={`px-1.5 py-0.5 rounded text-xs font-mono ${dark?"bg-stone-700 text-lime-300":"bg-stone-100 text-lime-700"}`}>{children}</code>
          ),
          hr: () => <hr className={`my-3 ${dark?"border-stone-600":"border-stone-200"}`} />,
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════
// VARIANTS TABLE  — renders parsed JSON as a styled grid
// ═══════════════════════════════════════════════════════════════
function VariantsTable({ raw, dark }: { raw: string | null; dark: boolean }) {
  if (!raw?.trim()) return null;
  const rows = parseVariants(raw);

  // Fallback: plain text if not valid JSON array
  if (rows.length === 0) {
    return <p className={`text-[15px] leading-relaxed ${dark?"text-stone-300":"text-stone-700"}`}>{raw}</p>;
  }

  return (
    <div className="overflow-hidden rounded-xl border border-amber-700/30">
      {/* Table header */}
      <div className={`grid grid-cols-2 px-4 py-2 text-xs font-black uppercase tracking-widest
        ${dark?"bg-amber-900/60 text-amber-300":"bg-amber-800 text-amber-100"}`}>
        <span>Nama Opsi</span>
        <span>Takaran</span>
      </div>
      {/* Table rows */}
      {rows.map((row, i) => (
        <div key={i}
          className={`grid grid-cols-2 px-4 py-2.5 text-sm border-t border-amber-700/20
            ${i % 2 === 0
              ? dark ? "bg-stone-800/50" : "bg-amber-50/60"
              : dark ? "bg-stone-800/20" : "bg-white/60"
            }`}>
          <span className={`font-semibold ${dark?"text-stone-200":"text-stone-800"}`}>{row.name}</span>
          <span className={`font-mono ${dark?"text-lime-300":"text-lime-700"}`}>{row.takaran}</span>
        </div>
      ))}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════
// MENU VISUAL FALLBACK
// ═══════════════════════════════════════════════════════════════
function MenuVisual({ menu, large=false, overrideEmoji }: { menu: Menu; large?: boolean; overrideEmoji?: string }) {
  const n = menu.name.toLowerCase();
  const t = (menu.serve_type||"").toLowerCase();
  let gradient = "from-amber-800 via-yellow-700 to-amber-600"; let icon = "☕";
  if (n.includes("matcha")||n.includes("green tea"))              { gradient="from-green-900 via-green-700 to-lime-500";    icon="🍵"; }
  else if (n.includes("chocolate")||n.includes("coklat"))         { gradient="from-amber-950 via-amber-800 to-amber-600";  icon="🍫"; }
  else if (n.includes("latte")||n.includes("milk")||n.includes("susu")) { gradient="from-amber-700 via-amber-500 to-yellow-300"; icon="🥛"; }
  else if (n.includes("es ")||t.includes("ice")||t.includes("cold"))    { gradient="from-sky-700 via-blue-500 to-cyan-400";      icon="🧊"; }
  else if (n.includes("juice")||n.includes("jus"))                { gradient="from-orange-600 via-orange-400 to-yellow-300";icon="🍊"; }
  else if (n.includes("tea")||n.includes("teh"))                  { gradient="from-green-700 via-teal-500 to-emerald-400"; icon="🫖"; }
  else if (n.includes("frappe")||n.includes("smoothie"))          { gradient="from-purple-700 via-pink-500 to-rose-400";   icon="🥤"; }
  else if (n.includes("pasta")||n.includes("mie"))                { gradient="from-yellow-700 via-orange-600 to-amber-500";icon="🍝"; }
  else if (n.includes("rice")||n.includes("nasi")||n.includes("fried")) { gradient="from-yellow-800 via-amber-700 to-yellow-500";icon="🍚"; }
  else if (n.includes("bread")||n.includes("roti")||n.includes("croissant")) { gradient="from-amber-700 via-yellow-600 to-amber-400"; icon="🥐"; }
  else if (n.includes("cake")||n.includes("kue")||n.includes("pastry"))  { gradient="from-pink-700 via-rose-500 to-pink-400"; icon="🍰"; }
  else if (n.includes("salad")||n.includes("sayur"))              { gradient="from-green-700 via-emerald-500 to-lime-400"; icon="🥗"; }
  const displayIcon = overrideEmoji || (menu.emoji) || icon;
  return (
    <div className={`bg-gradient-to-br ${gradient} flex items-center justify-center rounded-2xl shadow-inner select-none shrink-0 ${large?"w-full h-48":"w-20 h-20"}`}>
      <span className={large?"text-7xl":"text-3xl"}>{displayIcon}</span>
    </div>
  );
}
function MenuImage({ menu, large=false }: { menu: Menu; large?: boolean }) {
  if (menu.image_url) return (
    <div className={`relative overflow-hidden rounded-2xl shrink-0 ${large?"w-full h-48":"w-20 h-20"}`}>
      <Image src={menu.image_url} alt={menu.name} fill className="object-cover" sizes={large?"448px":"80px"} />
    </div>
  );
  return <MenuVisual menu={menu} large={large} />;
}

// ═══════════════════════════════════════════════════════════════
// TOAST SYSTEM
// ═══════════════════════════════════════════════════════════════
const TOAST_CLS: Record<ToastKind,string> = {
  success: "bg-lime-600 border-lime-500/50 text-white",
  error:   "bg-rose-700 border-rose-500/50 text-white",
  warning: "bg-amber-600 border-amber-500/50 text-white",
  loading: "bg-stone-800 border-stone-600 text-stone-100",
};
const TOAST_ICON: Record<ToastKind,string> = { success:"✅",error:"❌",warning:"⚠️",loading:"⏳" };

function ToastStack({ toasts, remove }: { toasts: ToastItem[]; remove:(id:number)=>void }) {
  if (!toasts.length) return null;
  return (
    <div className="fixed top-4 inset-x-0 z-[300] flex flex-col items-center gap-2 px-4 pointer-events-none">
      {toasts.map(t => (
        <div key={t.id} onClick={()=>t.kind!=="loading"&&remove(t.id)}
          className={`w-full max-w-sm flex items-start gap-3 px-4 py-3 rounded-2xl border shadow-2xl text-sm font-semibold pointer-events-auto select-none ${TOAST_CLS[t.kind]}`}
          style={{animation:"toastIn 0.2s cubic-bezier(0.34,1.56,0.64,1) both"}}>
          <span className="shrink-0 text-base leading-none mt-px">{TOAST_ICON[t.kind]}</span>
          <span className="flex-1 leading-snug">{t.msg}</span>
          {t.kind!=="loading" && <span className="shrink-0 opacity-50 text-lg leading-none -mr-1">×</span>}
        </div>
      ))}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════
// UPLOAD PROGRESS BAR
// ═══════════════════════════════════════════════════════════════
function UploadProgressBar({ pct, dm }: { pct: number; dm: boolean }) {
  return (
    <div className={`rounded-xl overflow-hidden border mt-2 ${dm?"bg-stone-800/80 border-stone-700":"bg-stone-100 border-stone-200"}`}>
      <div className="flex items-center gap-3 px-4 py-2.5">
        <div className="w-3.5 h-3.5 rounded-full border-2 border-lime-400 border-t-transparent animate-spin shrink-0" />
        <span className={`text-xs font-semibold flex-1 ${dm?"text-stone-300":"text-stone-600"}`}>Mengupload foto...</span>
        <span className={`text-xs font-black tabular-nums ${dm?"text-lime-400":"text-lime-600"}`}>{pct}%</span>
      </div>
      <div className={`h-1 ${dm?"bg-stone-700":"bg-stone-200"}`}>
        <div className="h-full bg-gradient-to-r from-lime-500 to-green-400 transition-[width] duration-300 ease-out" style={{width:`${pct}%`}} />
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════
// SMALL REUSABLE UI
// ═══════════════════════════════════════════════════════════════
function Spinner({ dark, label }: { dark:boolean; label:string }) {
  return (
    <div className="flex items-center justify-center py-10 gap-3">
      <div className="w-5 h-5 rounded-full border-2 border-lime-500 border-t-transparent animate-spin" />
      <span className={`text-sm ${dark?"text-stone-400":"text-stone-500"}`}>{label}</span>
    </div>
  );
}
function EmptyState({ icon, text, dark }: { icon:string; text:string; dark:boolean }) {
  return (
    <div className={`text-center py-12 rounded-3xl ${dark?"bg-white/[0.03] border border-white/10":"bg-white/60 border border-stone-200"}`}>
      <div className="text-4xl mb-2">{icon}</div>
      <p className={`text-sm ${dark?"text-stone-400":"text-stone-500"}`}>{text}</p>
    </div>
  );
}
function SectionLabel({ text, dark }: { text:string; dark:boolean }) {
  return <p className={`text-xs font-black uppercase tracking-widest ${dark?"text-stone-500":"text-stone-400"}`}>{text}</p>;
}
function FormField({ label, hint, children }: { label:string; hint?:string; children:React.ReactNode }) {
  return (
    <div>
      <label className="block text-sm font-semibold text-stone-400 mb-1">
        {label}
        {hint && <span className="ml-1.5 text-xs font-normal text-stone-500 italic">{hint}</span>}
      </label>
      {children}
    </div>
  );
}
function MarkdownHint({ dark }: { dark: boolean }) {
  return (
    <p className={`text-[11px] mt-1 ${dark?"text-stone-500":"text-stone-400"}`}>
      Gunakan <code className={`px-1 rounded text-[10px] font-mono ${dark?"bg-stone-700 text-amber-300":"bg-stone-100 text-amber-700"}`}>**teks**</code> untuk <strong>bold</strong>, dan{" "}
      <code className={`px-1 rounded text-[10px] font-mono ${dark?"bg-stone-700 text-amber-300":"bg-stone-100 text-amber-700"}`}>- item</code> untuk list.
    </p>
  );
}
function AnimatedField({ show, children }: { show:boolean; children:React.ReactNode }) {
  return (
    <div className="overflow-hidden transition-all duration-300 ease-in-out"
      style={{maxHeight:show?"220px":"0px",opacity:show?1:0,pointerEvents:show?"auto":"none"}}>
      <div className="pt-0.5">{children}</div>
    </div>
  );
}
function CategoryTypeBadge({ isBeverage, dark }: { isBeverage:boolean; dark:boolean }) {
  return (
    <div className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold w-fit
      ${isBeverage
        ? dark?"bg-sky-900/50 text-sky-300 border border-sky-700/50":"bg-sky-50 text-sky-700 border border-sky-200"
        : dark?"bg-orange-900/50 text-orange-300 border border-orange-700/50":"bg-orange-50 text-orange-700 border border-orange-200"}`}>
      <span>{isBeverage?"🥤":"🍽️"}</span>
      <span>{isBeverage?"Minuman — Serve Type & Size aktif":"Makanan — Serve Type & Size disembunyikan"}</span>
    </div>
  );
}
function auditLabel(action:string): { icon:string; label:string; color:string } {
  switch(action) {
    case "ADD_MENU":    return { icon:"✨", label:"Menu Ditambahkan", color:"text-lime-500" };
    case "UPDATE_MENU": return { icon:"✏️",  label:"Menu Diperbarui",  color:"text-amber-400" };
    case "DELETE_MENU": return { icon:"🗑️", label:"Menu Dihapus",     color:"text-rose-400" };
    default:            return { icon:"📝", label:action,            color:"text-stone-400" };
  }
}
function MenuCard({ menu, onSelect, dm, cardCls, chipCoffee, chipMatcha }: {
  menu:Menu; onSelect:()=>void; dm:boolean; cardCls:string; chipCoffee:string; chipMatcha:string;
}) {
  return (
    <button onClick={onSelect}
      className={`w-full text-left rounded-2xl p-4 flex gap-4 items-center active:scale-[0.98] transition-all duration-150 ${cardCls}`}>
      <MenuImage menu={menu} />
      <div className="flex-1 min-w-0">
        <p className={`font-bold text-base leading-tight mb-1.5 ${dm?"text-stone-100":"text-stone-900"}`}>{menu.name}</p>
        <div className="flex gap-1 flex-wrap mb-2">
          {menu.serve_type && <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${chipCoffee}`}>{menu.serve_type}</span>}
          {menu.size       && <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${chipMatcha}`}>{menu.size}</span>}
        </div>
        <p className={`text-sm font-black ${dm?"text-amber-400":"text-amber-800"}`}>Rp {menu.price?.toLocaleString("id-ID")}</p>
      </div>
      <span className={`text-2xl font-light ${dm?"text-stone-500":"text-stone-300"}`}>›</span>
    </button>
  );
}

// ═══════════════════════════════════════════════════════════════
// VARIANTS DYNAMIC INPUT ROWS  (Feature #3 — edit/add form)
// ═══════════════════════════════════════════════════════════════
function VariantInputRows({
  rows, onChange, dark, inputCls,
}: {
  rows: VariantRow[];
  onChange: (rows: VariantRow[]) => void;
  dark: boolean;
  inputCls: string;
}) {
  const update = (i: number, field: keyof VariantRow, val: string) => {
    const next = rows.map((r, idx) => idx === i ? { ...r, [field]: val } : r);
    onChange(next);
  };
  const remove = (i: number) => onChange(rows.filter((_, idx) => idx !== i));
  const add    = () => onChange([...rows, { name: "", takaran: "" }]);

  return (
    <div className="space-y-2">
      {rows.length > 0 && (
        <div className={`grid grid-cols-2 gap-2 px-1 text-[10px] font-black uppercase tracking-widest ${dark?"text-stone-500":"text-stone-400"}`}>
          <span>Nama Opsi</span>
          <span>Takaran</span>
        </div>
      )}
      {rows.map((row, i) => (
        <div key={i} className="flex gap-2 items-center">
          <input
            type="text"
            placeholder="cth: Normal 100%"
                    // name field
            value={row.name}
            onChange={e => update(i,"name",e.target.value)}
            className={`flex-1 px-3 py-2.5 rounded-xl text-sm ${inputCls}`}
          />
          <input
            type="text"
            placeholder="cth: 15ml"
            value={row.takaran}
            onChange={e => update(i,"takaran",e.target.value)}
            className={`flex-1 px-3 py-2.5 rounded-xl text-sm ${inputCls}`}
          />
          <button onClick={() => remove(i)}
            className={`shrink-0 w-9 h-9 rounded-xl flex items-center justify-center text-base transition
              ${dark?"bg-rose-900/50 hover:bg-rose-800 text-rose-300":"bg-rose-50 hover:bg-rose-100 text-rose-500 border border-rose-200"}`}>
            🗑️
          </button>
        </div>
      ))}
      <button onClick={add}
        className={`w-full py-2.5 rounded-xl text-xs font-bold border-2 border-dashed transition
          ${dark?"border-stone-600 hover:border-lime-600 text-stone-400 hover:text-lime-400":"border-stone-300 hover:border-lime-500 text-stone-400 hover:text-lime-600"}`}>
        + Tambah Baris Takaran
      </button>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════
// KDS SECTION BLOCK  — reusable titled content block for detail view
// ═══════════════════════════════════════════════════════════════
function KdsSection({ title, icon, dm, children }: {
  title: string; icon: string; dm: boolean; children: React.ReactNode;
}) {
  const boxBg = dm ? "bg-stone-800/60 border border-stone-700" : "bg-stone-50 border border-stone-200";
  return (
    <div className={`rounded-2xl p-5 space-y-3 ${boxBg}`}>
      <div className="flex items-center gap-2">
        <span className={`inline-block w-1 h-5 rounded-full ${dm?"bg-lime-500":"bg-lime-600"}`} />
        <span className={`text-xs font-black uppercase tracking-widest ${dm?"text-lime-400":"text-lime-700"}`}>
          {icon} {title}
        </span>
      </div>
      {children}
    </div>
  );
}


// ═══════════════════════════════════════════════════════════════
// EMOJI PICKER  — lightweight grid, no library needed
// ═══════════════════════════════════════════════════════════════
const SOP_EMOJIS = ["📄","📋","📝","🗒️","🗂️","🌅","🌙","🌞","⚡","🔑",
  "☕","🍵","🧋","🥤","🍹","🍸","🍽️","🥗","🍞","🥐",
  "🧹","🧽","🫧","🪣","🧴","⛑️","🦺","🚨","🔒","🔐",
  "✅","❌","⚠️","💡","📌","🔧","⚙️","🛠️","📊","🎯"];

const MENU_EMOJIS = ["☕","🍵","🧋","🥤","🍹","🍸","🥛","🧃","🫖","🍺",
  "🍽️","🥗","🍝","🍜","🍛","🍚","🍱","🥘","🍲","🫕",
  "🥐","🍞","🥖","🥨","🧁","🍰","🎂","🍮","🍩","🍪",
  "🍊","🍋","🍓","🫐","🍇","🍑","🥭","🍍","🥝","🫒",
  "🥩","🍗","🍖","🥓","🌮","🌯","🥙","🫔","🥪","🍔"];

function EmojiPickerGrid({ value, onChange, emojis, dark }: {
  value: string; onChange: (e: string) => void; emojis: string[]; dark: boolean;
}) {
  return (
    <div>
      <div className="flex items-center gap-2 mb-2">
        <div className={`flex-1 flex items-center gap-2 px-3 py-2 rounded-xl border ${dark?"bg-stone-800 border-stone-600":"bg-white border-stone-300"}`}>
          <span className="text-2xl leading-none">{value || "❓"}</span>
          <input
            type="text"
            value={value}
            onChange={e=>onChange(e.target.value)}
            placeholder="Ketik emoji atau pilih..."
            className={`flex-1 text-sm outline-none bg-transparent ${dark?"text-stone-200 placeholder-stone-500":"text-stone-700 placeholder-stone-400"}`}
            maxLength={4}
          />
          {value && (
            <button onClick={()=>onChange("")} className={`text-lg leading-none opacity-40 hover:opacity-80 transition`}>×</button>
          )}
        </div>
      </div>
      <div className="grid grid-cols-10 gap-1">
        {emojis.map(e=>(
          <button key={e} onClick={()=>onChange(e)}
            className={`w-full aspect-square rounded-lg text-xl flex items-center justify-center transition
              ${value===e
                ? dark?"bg-lime-700 ring-2 ring-lime-400":"bg-lime-100 ring-2 ring-lime-500"
                : dark?"hover:bg-stone-700":"hover:bg-stone-100"}`}>
            {e}
          </button>
        ))}
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════
// MAIN COMPONENT
// ═══════════════════════════════════════════════════════════════
export default function Home() {
  const [darkMode, setDarkMode]   = useState(false);
  const [activeTab, setActiveTab] = useState<Tab>("home");

  // ── Home / Search / Catalog ──────────────────────────────────
  const [searchQuery, setSearchQuery]                 = useState("");
  const [searchResults, setSearchResults]             = useState<Menu[]>([]);
  const [searchLoading, setSearchLoading]             = useState(false);
  const [categories, setCategories]                   = useState<Category[]>([]);
  const [subCategories, setSubCategories]             = useState<SubCategory[]>([]);
  const [selectedCategory, setSelectedCategory]       = useState<Category | null>(null);
  const [selectedSubCategory, setSelectedSubCategory] = useState<SubCategory | null>(null);
  const [catalogMenus, setCatalogMenus]               = useState<Menu[]>([]);
  const [catalogTotal, setCatalogTotal]               = useState(0);
  const [catalogPage, setCatalogPage]                 = useState(1);
  const [catalogHasMore, setCatalogHasMore]           = useState(false);
  const [catalogLoading, setCatalogLoading]           = useState(false);
  const [catalogLoadingMore, setCatalogLoadingMore]   = useState(false);
  const [selectedMenu, setSelectedMenu]               = useState<Menu | null>(null);

  // ── KDS Full Screen (Feature #1) ─────────────────────────────
  const [kdsMode, setKdsMode] = useState(false);

  // ── Edit Mode (Manajemen Kategori) ──────────────────────────
  const [isEditMode, setIsEditMode]       = useState(false);
  const [catCrudLoading, setCatCrudLoading] = useState(false);

  // ── SOP Full Screen ─────────────────────────────────────────
  const [sopFullScreen, setSopFullScreen] = useState<GeneralSop | null>(null);

  // ── Inline Edit ──────────────────────────────────────────────
  const [editingMenu, setEditingMenu]       = useState(false);
  const [editName, setEditName]             = useState("");
  const [editServeType, setEditServeType]   = useState("");
  const [editSize, setEditSize]             = useState("");
  const [editPrice, setEditPrice]           = useState("");
  const [editSop, setEditSop]               = useState("");
  const [editIngredients, setEditIngredients] = useState("");
  const [editNotes, setEditNotes]           = useState("");
  const [editVariants, setEditVariants]     = useState<VariantRow[]>([]);
  const [editImgFile, setEditImgFile]       = useState<File | null>(null);
  const [editImgPreview, setEditImgPreview] = useState<string | null>(null);
  const [editImgDeleted, setEditImgDeleted] = useState(false);
  const [editSaving, setEditSaving]         = useState(false);
  const editImgRef                          = useRef<HTMLInputElement>(null);

  // ── Audit Log ────────────────────────────────────────────────
  const [auditOpen, setAuditOpen]       = useState(false);
  const [auditLogs, setAuditLogs]       = useState<AuditLog[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);

  // ── SOP Umum ─────────────────────────────────────────────────
  const [generalSops, setGeneralSops]       = useState<GeneralSop[]>([]);
  const [sopLoading, setSopLoading]         = useState(false);
  const [expandedSopId, setExpandedSopId]   = useState<number | null>(null);
  const [sopModal, setSopModal]             = useState<{mode:"add"|"edit";sop?:GeneralSop}|null>(null);
  const [sopFormTitle, setSopFormTitle]     = useState("");
  const [sopFormContent, setSopFormContent] = useState("");
  const [sopFormIcon, setSopFormIcon]       = useState("");
  const [sopSaving, setSopSaving]           = useState(false);

  // ── Add Menu ─────────────────────────────────────────────────
  const [addCategories, setAddCategories]       = useState<Category[]>([]);
  const [addSubCategories, setAddSubCategories] = useState<SubCategory[]>([]);
  const [addCategoryId, setAddCategoryId]       = useState("");
  const [addSubCategoryId, setAddSubCategoryId] = useState("");
  const [addForm, setAddForm] = useState({
    name:"", serve_type:"", size:"", price:"",
    sop_text:"", ingredients:"", notes:"",
  });
  const [addVariants, setAddVariants]   = useState<VariantRow[]>([]);
  const [addImgFile, setAddImgFile]     = useState<File | null>(null);
  const [addImgPreview, setAddImgPreview] = useState<string | null>(null);
  const [addEmoji, setAddEmoji]           = useState("");
  const [editEmoji, setEditEmoji]         = useState("");
  const [addLoading, setAddLoading]     = useState(false);
  const addFormTopRef                   = useRef<HTMLDivElement>(null);

  // ── Beverage type override (null = auto-detect) ─────────────
  const [isBeverageOverride, setIsBeverageOverride] = useState<boolean|null>(null);

  // ── Add Category (inline di form) ────────────────────────────
  const [showAddCatInForm, setShowAddCatInForm] = useState(false);
  const [newCatNameInForm, setNewCatNameInForm] = useState("");
  const [addCatInFormLoading, setAddCatInFormLoading] = useState(false);

  // ── Add Sub-Category ─────────────────────────────────────────
  const [showAddSubCat, setShowAddSubCat]       = useState(false);
  const [newSubCatName, setNewSubCatName]       = useState("");
  const [addSubCatLoading, setAddSubCatLoading] = useState(false);

  // ── Toast ────────────────────────────────────────────────────
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastCounter        = useRef(0);

  // ── Upload progress ──────────────────────────────────────────
  const [uploadPct, setUploadPct] = useState(0);
  const [uploading, setUploading] = useState(false);
  const uploadTimer               = useRef<ReturnType<typeof setInterval>|null>(null);

  // ── Derived ──────────────────────────────────────────────────
  const addSelectedCategoryName = addCategories.find(c=>String(c.id)===addCategoryId)?.name||"";
  // Pakai override jika user set manual, fallback ke auto-detect
  const addIsBeverage = isBeverageOverride !== null ? isBeverageOverride : isBeverageCategory(addSelectedCategoryName);
  const isSearching             = searchQuery.trim().length > 0;

  // ── Lock body scroll when KDS mode is on ─────────────────────
  useEffect(() => {
    document.body.style.overflow = (kdsMode || !!sopFullScreen) ? "hidden" : "";
    return () => { document.body.style.overflow = ""; };
  }, [kdsMode, sopFullScreen]);

  // ═══════════════════════════════════════════════════════════════
  // TOAST HELPERS
  // ═══════════════════════════════════════════════════════════════
  const removeToast = useCallback((id:number) => setToasts(p=>p.filter(t=>t.id!==id)), []);
  const toast = useCallback((kind:ToastKind, msg:string, ms=4000): number => {
    const id = ++toastCounter.current;
    setToasts(p=>[...p.slice(-3),{id,kind,msg}]);
    if (kind!=="loading") setTimeout(()=>removeToast(id), ms);
    return id;
  }, [removeToast]);
  const resolveToast = useCallback((id:number, kind:ToastKind, msg:string, ms=4000) => {
    setToasts(p=>p.map(t=>t.id===id?{...t,kind,msg}:t));
    setTimeout(()=>removeToast(id), ms);
  }, [removeToast]);

  // ═══════════════════════════════════════════════════════════════
  // UPLOAD PROGRESS
  // ═══════════════════════════════════════════════════════════════
  const startUpload = () => {
    setUploading(true); setUploadPct(0);
    uploadTimer.current = setInterval(()=>{
      setUploadPct(p=>{ if(p>=85){clearInterval(uploadTimer.current!);return p;} return Math.min(85,p+Math.floor(Math.random()*12+4)); });
    }, 350);
  };
  const finishUpload = (ok:boolean) => {
    clearInterval(uploadTimer.current!);
    if(ok){setUploadPct(100);setTimeout(()=>{setUploading(false);setUploadPct(0);},700);}
    else{setUploadPct(0);setUploading(false);}
  };

  // ═══════════════════════════════════════════════════════════════
  // DATA FETCHING
  // ═══════════════════════════════════════════════════════════════
  useEffect(() => {
    const run = async () => {
      if (!isSearching){setSearchResults([]);return;}
      setSearchLoading(true);
      const {data} = await supabase.from("menus").select("*").ilike("name",`%${searchQuery}%`);
      setSearchResults(data||[]); setSearchLoading(false);
    };
    const t = setTimeout(run,300); return ()=>clearTimeout(t);
  }, [searchQuery]);

  useEffect(() => {
    supabase.from("categories").select("*").order("name")
      .then(({data})=>{if(data){setCategories(data);setAddCategories(data);}});
  }, []);

  useEffect(() => {
    if (!selectedCategory) {
      setSubCategories([]); setSelectedSubCategory(null); setCatalogMenus([]);
      setSelectedMenu(null); setCatalogTotal(0); setCatalogPage(1); setCatalogHasMore(false); return;
    }
    supabase.from("sub_categories").select("*").eq("category_id",selectedCategory.id).order("name")
      .then(({data})=>{
        if(data) setSubCategories(data);
        setSelectedSubCategory(null); setCatalogMenus([]); setSelectedMenu(null);
        setCatalogTotal(0); setCatalogPage(1); setCatalogHasMore(false);
      });
  }, [selectedCategory]);

  useEffect(() => {
    if (!selectedSubCategory){
      setCatalogMenus([]); setSelectedMenu(null);
      setCatalogTotal(0); setCatalogPage(1); setCatalogHasMore(false); return;
    }
    setCatalogLoading(true); setCatalogPage(1);
    supabase.from("menus").select("*",{count:"exact"})
      .eq("sub_category_id",selectedSubCategory.id).order("name").range(0,MENUS_PER_PAGE-1)
      .then(({data,count})=>{
        const total=count??0;
        setCatalogMenus(data||[]); setCatalogTotal(total);
        setCatalogHasMore(total>MENUS_PER_PAGE);
        setSelectedMenu(null); setCatalogLoading(false);
      });
  }, [selectedSubCategory]);

  useEffect(() => {
    if (!addCategoryId){
      setAddSubCategories([]); setAddSubCategoryId("");
      setShowAddSubCat(false); setNewSubCatName(""); return;
    }
    supabase.from("sub_categories").select("*").eq("category_id",addCategoryId).order("name")
      .then(({data})=>{if(data) setAddSubCategories(data); setAddSubCategoryId("");});
    setAddForm(p=>({...p,serve_type:"",size:""}));
    setShowAddSubCat(false); setNewSubCatName("");
  }, [addCategoryId]);

  useEffect(() => {
    if (activeTab!=="sop") return;
    setSopLoading(true);
    supabase.from("general_sops").select("*").order("title")
      .then(({data})=>{if(data) setGeneralSops(data); setSopLoading(false);});
  }, [activeTab]);

  useEffect(() => {
    if (!auditOpen||!selectedMenu) return;
    setAuditLoading(true);
    supabase.from("audit_logs").select("*").eq("menu_id",selectedMenu.id)
      .order("created_at",{ascending:false})
      .then(({data})=>{setAuditLogs((data as AuditLog[])||[]);setAuditLoading(false);});
  }, [auditOpen, selectedMenu]);

  // ═══════════════════════════════════════════════════════════════
  // HELPERS
  // ═══════════════════════════════════════════════════════════════
  const logAudit = async (action_type:string, menu_id:number|null, old_data:unknown, new_data:unknown) => {
    await supabase.from("audit_logs").insert({action_type,menu_id,old_data,new_data});
  };

  const uploadImage = async (file:File, folder="menu"): Promise<string|null> => {
    const err = validateImage(file);
    if(err){toast("error",err,6000);return null;}
    startUpload();
    const ext=file.name.split(".").pop();
    const path=`${folder}/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
    const {error} = await supabase.storage.from("menu-images").upload(path,file,{upsert:true});
    if(error){finishUpload(false);toast("error",`Upload gagal: ${error.message}`,6000);return null;}
    finishUpload(true);
    return supabase.storage.from("menu-images").getPublicUrl(path).data.publicUrl;
  };

  const syncSelectedMenu = (updated:Menu) => {
    setSelectedMenu(updated);
    setCatalogMenus(p=>p.map(m=>m.id===updated.id?updated:m));
    setSearchResults(p=>p.map(m=>m.id===updated.id?updated:m));
  };

  const closeMenuDetail = () => {
    setSelectedMenu(null); setEditingMenu(false);
    setEditImgFile(null); setEditImgPreview(null);
    setAuditOpen(false); setAuditLogs([]);
    setKdsMode(false);
  };

  const loadMoreMenus = async () => {
    if (!selectedSubCategory||catalogLoadingMore) return;
    setCatalogLoadingMore(true);
    const next = catalogPage+1;
    const {data} = await supabase.from("menus").select("*")
      .eq("sub_category_id",selectedSubCategory.id).order("name")
      .range((next-1)*MENUS_PER_PAGE, next*MENUS_PER_PAGE-1);
    if(data){setCatalogMenus(p=>[...p,...data]);setCatalogPage(next);setCatalogHasMore(next*MENUS_PER_PAGE<catalogTotal);}
    setCatalogLoadingMore(false);
  };

  // ═══════════════════════════════════════════════════════════════
  // KATEGORI CRUD — Mode Edit
  // ═══════════════════════════════════════════════════════════════
  const handleAddCategory = async () => {
    if (!checkPin()) return;
    const name = window.prompt("Nama kategori baru:");
    if (!name?.trim()) return;
    setCatCrudLoading(true);
    const tid = toast("loading", "Menambah kategori...");
    const { data, error } = await supabase.from("categories").insert({ name: name.trim() }).select().single();
    if (error) { resolveToast(tid, "error", "Gagal menambah kategori."); }
    else {
      const updated = [...categories, data].sort((a,b)=>a.name.localeCompare(b.name));
      setCategories(updated);
      setAddCategories(updated);
      resolveToast(tid, "success", `Kategori "${data.name}" ditambahkan.`);
    }
    setCatCrudLoading(false);
  };

  const handleEditCategory = async (cat: Category) => {
    if (!checkPin()) return;
    const name = window.prompt("Ubah nama kategori:", cat.name);
    if (!name?.trim() || name.trim() === cat.name) return;
    setCatCrudLoading(true);
    const tid = toast("loading", "Memperbarui kategori...");
    const { error } = await supabase.from("categories").update({ name: name.trim() }).eq("id", cat.id);
    if (error) { resolveToast(tid, "error", "Gagal memperbarui kategori."); }
    else {
      const updated = categories.map(c=>c.id===cat.id?{...c,name:name.trim()}:c).sort((a,b)=>a.name.localeCompare(b.name));
      setCategories(updated);
      setAddCategories(updated);
      if (selectedCategory?.id === cat.id) setSelectedCategory({...cat, name: name.trim()});
      resolveToast(tid, "success", `Kategori diperbarui menjadi "${name.trim()}".`);
    }
    setCatCrudLoading(false);
  };

  const handleDeleteCategory = async (cat: Category) => {
    if (!checkPin()) return;
    const ok = window.confirm(
      `⚠️ Hapus kategori "${cat.name}"?\n\nPERINGATAN KERAS: Semua sub-kategori dan menu di dalam kategori ini mungkin akan ikut terhapus atau tidak bisa diakses!\n\nAksi ini TIDAK BISA dibatalkan.`
    );
    if (!ok) return;
    setCatCrudLoading(true);
    const tid = toast("loading", "Menghapus kategori...");
    const { error } = await supabase.from("categories").delete().eq("id", cat.id);
    if (error) { resolveToast(tid, "error", "Gagal menghapus kategori."); }
    else {
      const updated = categories.filter(c=>c.id!==cat.id);
      setCategories(updated);
      setAddCategories(updated);
      if (selectedCategory?.id === cat.id) { setSelectedCategory(null); setSubCategories([]); setCatalogMenus([]); }
      resolveToast(tid, "success", `Kategori "${cat.name}" dihapus.`);
    }
    setCatCrudLoading(false);
  };

  const handleAddSubCategoryEditMode = async () => {
    if (!selectedCategory) return;
    if (!checkPin()) return;
    const name = window.prompt(`Nama sub-kategori baru untuk "${selectedCategory.name}":`);
    if (!name?.trim()) return;
    setCatCrudLoading(true);
    const tid = toast("loading", "Menambah sub-kategori...");
    const { data, error } = await supabase.from("sub_categories").insert({ category_id: selectedCategory.id, name: name.trim() }).select().single();
    if (error) { resolveToast(tid, "error", "Gagal menambah sub-kategori."); }
    else {
      setSubCategories(p=>[...p,data].sort((a,b)=>a.name.localeCompare(b.name)));
      resolveToast(tid, "success", `Sub-kategori "${data.name}" ditambahkan.`);
    }
    setCatCrudLoading(false);
  };

  const handleEditSubCategory = async (sub: SubCategory) => {
    if (!checkPin()) return;
    const name = window.prompt("Ubah nama sub-kategori:", sub.name);
    if (!name?.trim() || name.trim() === sub.name) return;
    setCatCrudLoading(true);
    const tid = toast("loading", "Memperbarui sub-kategori...");
    const { error } = await supabase.from("sub_categories").update({ name: name.trim() }).eq("id", sub.id);
    if (error) { resolveToast(tid, "error", "Gagal memperbarui sub-kategori."); }
    else {
      setSubCategories(p=>p.map(s=>s.id===sub.id?{...s,name:name.trim()}:s).sort((a,b)=>a.name.localeCompare(b.name)));
      if (selectedSubCategory?.id === sub.id) setSelectedSubCategory({...sub, name: name.trim()});
      resolveToast(tid, "success", `Sub-kategori diperbarui menjadi "${name.trim()}".`);
    }
    setCatCrudLoading(false);
  };

  const handleDeleteSubCategory = async (sub: SubCategory) => {
    if (!checkPin()) return;
    const ok = window.confirm(
      `⚠️ Hapus sub-kategori "${sub.name}"?\n\nPERINGATAN: Semua menu di dalam sub-kategori ini mungkin tidak bisa diakses!\n\nAksi ini TIDAK BISA dibatalkan.`
    );
    if (!ok) return;
    setCatCrudLoading(true);
    const tid = toast("loading", "Menghapus sub-kategori...");
    const { error } = await supabase.from("sub_categories").delete().eq("id", sub.id);
    if (error) { resolveToast(tid, "error", "Gagal menghapus sub-kategori."); }
    else {
      setSubCategories(p=>p.filter(s=>s.id!==sub.id));
      if (selectedSubCategory?.id === sub.id) { setSelectedSubCategory(null); setCatalogMenus([]); }
      resolveToast(tid, "success", `Sub-kategori "${sub.name}" dihapus.`);
    }
    setCatCrudLoading(false);
  };

  // ═══════════════════════════════════════════════════════════════
  // ADD CATEGORY (dari form Tambah Menu)
  // ═══════════════════════════════════════════════════════════════
  const handleAddCategoryInForm = async () => {
    if (!newCatNameInForm.trim()) { toast("warning", "Nama kategori tidak boleh kosong."); return; }
    setAddCatInFormLoading(true);
    const tid = toast("loading", "Menambah kategori...");
    const { data, error } = await supabase.from("categories").insert({ name: newCatNameInForm.trim() }).select().single();
    if (error) { resolveToast(tid, "error", "Gagal menambah kategori."); }
    else {
      const updated = [...addCategories, data].sort((a,b)=>a.name.localeCompare(b.name));
      setAddCategories(updated);
      setCategories(updated);
      setAddCategoryId(String(data.id));
      setNewCatNameInForm(""); setShowAddCatInForm(false);
      resolveToast(tid, "success", `Kategori "${data.name}" ditambahkan!`);
    }
    setAddCatInFormLoading(false);
  };

  // ═══════════════════════════════════════════════════════════════
  // ADD SUB-CATEGORY
  // ═══════════════════════════════════════════════════════════════
  const handleAddSubCategory = async () => {
    if (!newSubCatName.trim()){toast("warning","Nama sub-kategori tidak boleh kosong.");return;}
    if (!addCategoryId) return;
    setAddSubCatLoading(true);
    const tid = toast("loading","Menyimpan sub-kategori...");
    const {data,error} = await supabase.from("sub_categories")
      .insert({category_id:parseInt(addCategoryId),name:newSubCatName.trim()}).select().single();
    if(error){resolveToast(tid,"error","Gagal menambah sub-kategori.");setAddSubCatLoading(false);return;}
    if(data){setAddSubCategories(p=>[...p,data].sort((a,b)=>a.name.localeCompare(b.name)));setAddSubCategoryId(String(data.id));}
    setNewSubCatName(""); setShowAddSubCat(false); setAddSubCatLoading(false);
    resolveToast(tid,"success",`Sub-kategori "${newSubCatName.trim()}" ditambahkan.`);
  };

  // ═══════════════════════════════════════════════════════════════
  // SAVE EDIT
  // ═══════════════════════════════════════════════════════════════
  const handleSaveEdit = async () => {
    if (!selectedMenu) return;
    setEditSaving(true);
    const tid = toast("loading","Menyimpan perubahan...");
    let imageUrl: string | null = editImgDeleted ? null : selectedMenu.image_url;
    if (editImgFile){const url=await uploadImage(editImgFile,"edits");if(url) imageUrl=url;}
    const payload: Partial<Menu> = {
      name: editName,
      serve_type: editServeType||null,
      size: editSize||null,
      price: parseInt(editPrice),
      sop_text: formatSopText(editSop),
      ingredients: editIngredients||null,
      notes: editNotes||null,
      variants: editVariants.length>0 ? JSON.stringify(editVariants) : null,
      image_url: imageUrl,
      emoji: editEmoji||null,
    };
    const {error} = await supabase.from("menus").update(payload).eq("id",selectedMenu.id);
    if(error){resolveToast(tid,"error","Gagal menyimpan!");setEditSaving(false);return;}
    await logAudit("UPDATE_MENU",selectedMenu.id,
      {price:selectedMenu.price,sop_text:selectedMenu.sop_text,image_url:selectedMenu.image_url},payload);
    syncSelectedMenu({...selectedMenu,...payload} as Menu);
    setEditingMenu(false); setEditImgFile(null); setEditImgPreview(null); setEditImgDeleted(false);
    setEditSaving(false);  setAuditLogs([]);
    resolveToast(tid,"success","Menu berhasil diperbarui!");
  };

  // ═══════════════════════════════════════════════════════════════
  // DELETE MENU
  // ═══════════════════════════════════════════════════════════════
  const handleDeleteMenu = async (menu:Menu) => {
    if (!checkPin("🔒 Masukkan PIN Admin untuk menghapus menu:")) return;
    if (!window.confirm(`⚠️ Hapus menu "${menu.name}" secara permanen?\nAksi ini TIDAK BISA dibatalkan.`)) return;
    const tid = toast("loading","Menghapus menu...");
    const {error} = await supabase.from("menus").delete().eq("id",menu.id);
    if(error){resolveToast(tid,"error","Gagal menghapus menu!");return;}
    await logAudit("DELETE_MENU",menu.id,menu,null);
    setCatalogMenus(p=>p.filter(m=>m.id!==menu.id));
    setSearchResults(p=>p.filter(m=>m.id!==menu.id));
    setCatalogTotal(p=>Math.max(0,p-1));
    closeMenuDetail();
    resolveToast(tid,"success",`"${menu.name}" berhasil dihapus.`);
  };

  // ═══════════════════════════════════════════════════════════════
  // ADD MENU
  // ═══════════════════════════════════════════════════════════════
  const handleAddMenu = async () => {
    if (!checkPin()) return;
    if (!addSubCategoryId||!addForm.name||!addForm.price){
      toast("warning","Lengkapi semua field wajib (*) terlebih dahulu.");return;
    }
    setAddLoading(true);
    const tid = toast("loading","Menyimpan menu baru...");
    let imageUrl:string|null = null;
    if (addImgFile) imageUrl = await uploadImage(addImgFile);
    const payload = {
      sub_category_id : parseInt(addSubCategoryId),
      name            : addForm.name,
      serve_type      : addIsBeverage?(addForm.serve_type||null):null,
      size            : addIsBeverage?(addForm.size||null):null,
      price           : parseInt(addForm.price),
      sop_text        : formatSopText(addForm.sop_text),
      ingredients     : addForm.ingredients||null,
      notes           : addForm.notes||null,
      variants        : addVariants.length>0?JSON.stringify(addVariants):null,
      version         : 1,
      image_url       : imageUrl,
      emoji           : addEmoji||null,
    };
    const {data,error} = await supabase.from("menus").insert(payload).select().single();
    if(error){resolveToast(tid,"error","Gagal menambah menu. Coba lagi.");setAddLoading(false);return;}
    await logAudit("ADD_MENU",data?.id??null,null,payload);
    setAddForm({name:"",serve_type:"",size:"",price:"",sop_text:"",ingredients:"",notes:""});
    setAddVariants([]); setAddImgFile(null); setAddImgPreview(null); setAddEmoji("");
    setIsBeverageOverride(null);
    setAddCategoryId(""); setAddSubCategoryId("");
    setShowAddSubCat(false); setNewSubCatName("");
    setAddLoading(false);
    resolveToast(tid,"success",`"${payload.name}" berhasil ditambahkan!`);
    setTimeout(()=>addFormTopRef.current?.scrollIntoView({behavior:"smooth",block:"start"}),120);
  };

  // ═══════════════════════════════════════════════════════════════
  // SOP CRUD
  // ═══════════════════════════════════════════════════════════════
  const openSopModal = (mode:"add"|"edit", sop?: GeneralSop) => {
    if (!checkPin()) return;
    setSopFormTitle(sop?.title||""); setSopFormContent(sop?.content||""); setSopFormIcon(sop?.icon||""); setSopModal({mode,sop});
  };
  const handleSopSave = async () => {
    if (!sopFormTitle.trim()){toast("warning","Judul SOP tidak boleh kosong.");return;}
    setSopSaving(true);
    const tid = toast("loading","Menyimpan SOP...");
    const content = formatSopText(sopFormContent);
    if (sopModal?.mode==="add"){
      const {data,error} = await supabase.from("general_sops").insert({title:sopFormTitle,content,icon:sopFormIcon||undefined}).select().single();
      if(!error&&data){setGeneralSops(p=>[...p,data].sort((a,b)=>a.title.localeCompare(b.title)));resolveToast(tid,"success",`SOP "${sopFormTitle}" ditambahkan.`);}
      else resolveToast(tid,"error","Gagal menyimpan SOP.");
    } else if (sopModal?.sop){
      const {error} = await supabase.from("general_sops").update({title:sopFormTitle,content,icon:sopFormIcon||undefined}).eq("id",sopModal.sop.id);
      if(!error){setGeneralSops(p=>p.map(s=>s.id===sopModal.sop!.id?{...s,title:sopFormTitle,content,icon:sopFormIcon||undefined}:s));resolveToast(tid,"success","SOP berhasil diperbarui.");}
      else resolveToast(tid,"error","Gagal memperbarui SOP.");
    }
    setSopSaving(false); setSopModal(null);
  };
  const handleDeleteSop = async (sop:GeneralSop) => {
    if (!checkPin("🔒 Masukkan PIN Admin untuk menghapus SOP:")) return;
    if (!window.confirm(`⚠️ Hapus SOP "${sop.title}" secara permanen?\nAksi ini TIDAK BISA dibatalkan.`)) return;
    const tid = toast("loading","Menghapus SOP...");
    const {error} = await supabase.from("general_sops").delete().eq("id",sop.id);
    if(error){resolveToast(tid,"error","Gagal menghapus SOP!");return;}
    await logAudit("DELETE_SOP",null,sop,null);
    setGeneralSops(p=>p.filter(s=>s.id!==sop.id));
    if(expandedSopId===sop.id) setExpandedSopId(null);
    resolveToast(tid,"success",`SOP "${sop.title}" berhasil dihapus.`);
  };

  // ═══════════════════════════════════════════════════════════════
  // THEME
  // ═══════════════════════════════════════════════════════════════
  const dm = darkMode;
  const pageBg    = dm?"bg-gradient-to-br from-stone-950 via-stone-900 to-neutral-900 text-stone-100"
                      :"bg-gradient-to-br from-amber-50 via-stone-50 to-lime-50 text-stone-900";
  const cardCls   = dm?"bg-white/5 backdrop-blur-md border border-white/10 shadow-xl"
                      :"bg-white/80 backdrop-blur-md border border-stone-200/80 shadow-lg";
  const inputCls  = dm?"bg-stone-800/60 border border-stone-600 text-stone-100 placeholder-stone-500 focus:ring-2 focus:ring-lime-500 focus:border-lime-500 outline-none"
                      :"bg-white/90 border border-stone-300 text-stone-900 placeholder-stone-400 focus:ring-2 focus:ring-lime-500 focus:border-lime-500 outline-none";
  const textareaCls = `${inputCls} resize-none leading-relaxed`;
  const btnCoffee = `bg-gradient-to-r from-amber-900 via-amber-800 to-stone-700 hover:from-amber-800 hover:to-stone-600 text-amber-100 font-bold shadow-lg shadow-amber-900/30 transition-all duration-200 active:scale-95`;
  const btnMatcha = dm?"bg-gradient-to-r from-lime-800 to-green-800 hover:from-lime-700 hover:to-green-700 text-lime-100 font-semibold transition-all duration-200 active:scale-95"
                      :"bg-gradient-to-r from-lime-600 to-green-600 hover:from-lime-500 hover:to-green-500 text-white font-semibold shadow-md shadow-green-500/20 transition-all duration-200 active:scale-95";
  const btnGhost  = dm?"bg-stone-700/50 hover:bg-stone-700 text-stone-300 border border-stone-600 transition-all duration-200"
                      :"bg-stone-100 hover:bg-stone-200 text-stone-700 border border-stone-300 transition-all duration-200";
  const btnDanger = "bg-gradient-to-r from-rose-700 to-red-700 hover:from-rose-600 hover:to-red-600 text-white font-semibold shadow-md shadow-rose-900/30 transition-all duration-200 active:scale-95";
  const chipCoffee = dm?"bg-amber-900/50 text-amber-300 border border-amber-700/50":"bg-amber-100 text-amber-900 border border-amber-300";
  const chipMatcha = dm?"bg-lime-900/50 text-lime-300 border border-lime-700/50":"bg-lime-100 text-green-800 border border-lime-300";
  const tabActive   = dm?"text-lime-400 border-b-2 border-lime-400":"text-lime-700 border-b-2 border-lime-600";
  const tabInactive = dm?"text-stone-500 hover:text-stone-300":"text-stone-400 hover:text-stone-600";
  const mutedText   = dm?"text-stone-400":"text-stone-500";
  const sopTextCls  = `text-[15px] leading-relaxed whitespace-pre-line font-normal ${dm?"text-stone-200":"text-stone-800"}`;
  const dividerCls  = dm?"border-stone-700":"border-stone-200";

  // ═══════════════════════════════════════════════════════════════
  // MENU DETAIL CONTENT  — shared between normal + KDS mode
  // ═══════════════════════════════════════════════════════════════
  const renderMenuDetailContent = (menu: Menu, onBack: ()=>void, isKds: boolean) => {
    const startEdit = () => {
      if (!checkPin()) return;
      setEditName(menu.name||"");
      setEditServeType(menu.serve_type||"");
      setEditSize(menu.size||"");
      setEditPrice(String(menu.price));
      setEditSop(menu.sop_text||"");
      setEditIngredients(menu.ingredients||"");
      setEditNotes(menu.notes||"");
      setEditVariants(parseVariants(menu.variants));
      setEditEmoji(menu.emoji||"");
      setEditImgFile(null); setEditImgPreview(null); setEditImgDeleted(false);
      setEditingMenu(true); setAuditOpen(false);
    };
    const previewSrc = editImgPreview ?? (editImgFile ? null : null);

    // KDS mode: larger image, extra padding, no rounded card wrapper
    const imgH = isKds ? "h-64 sm:h-80" : "h-48";

    return (
      <>
        {/* ── Top bar ── */}
        <div className={`flex justify-between items-center px-5 pt-4 pb-1 ${isKds?"sticky top-0 z-10 backdrop-blur-xl bg-stone-950/90 border-b border-white/10":""}`}>
          <div className="flex items-center gap-2">
            <button onClick={()=>{onBack();closeMenuDetail();setKdsMode(false);}}
              className={`text-xs font-bold transition ${dm?"text-lime-400 hover:text-lime-300":"text-lime-700 hover:text-lime-600"}`}>
              ‹ {isKds?"Keluar KDS":"Kembali"}
            </button>
          </div>
          <div className="flex items-center gap-2">
            {/* Full screen toggle — Feature #1 */}
            {!editingMenu && !isKds && (
              <button
                onClick={()=>setKdsMode(true)}
                title="Mode KDS Barista"
                className={`text-xs font-bold px-3 py-1.5 rounded-xl flex items-center gap-1.5 ${btnMatcha}`}>
                <svg xmlns="http://www.w3.org/2000/svg" className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                  <path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"/>
                </svg>
                KDS
              </button>
            )}
            {!editingMenu && (
              <>
                <button onClick={startEdit} className={`text-xs font-bold px-3 py-1.5 rounded-xl ${btnCoffee}`}>✏️ Edit</button>
                <button onClick={()=>handleDeleteMenu(menu)} className={`text-xs font-bold px-3 py-1.5 rounded-xl ${btnDanger}`}>🗑️</button>
              </>
            )}
          </div>
        </div>

        {/* ── Image ── */}
        <div className="px-5 pt-2 pb-4">
          {editingMenu ? (
            <>
              <div className={`relative w-full ${imgH} rounded-2xl overflow-hidden`}>
                {editImgPreview
                  ? <Image src={editImgPreview} alt="preview" fill className="object-cover" sizes="448px" />
                  : (menu.image_url && !editImgDeleted)
                    ? <Image src={menu.image_url} alt="preview" fill className="object-cover" sizes="448px" />
                    : <MenuVisual menu={menu} large overrideEmoji={editEmoji||undefined} />
                }
              </div>
              <div className="mt-2 flex gap-2">
                <button onClick={()=>editImgRef.current?.click()}
                  className={`flex-1 py-2 rounded-xl text-xs font-bold ${btnGhost}`}>📷 Ganti Gambar</button>
                {(editImgPreview || (menu.image_url && !editImgDeleted)) && (
                  <button
                    onClick={()=>{
                      setEditImgFile(null);
                      setEditImgPreview(null);
                      setEditImgDeleted(true);
                      if(editImgRef.current) editImgRef.current.value="";
                    }}
                    className={`px-3 py-2 rounded-xl text-xs font-bold ${btnDanger}`}
                    title="Hapus gambar">
                    🗑️ Hapus Foto
                  </button>
                )}
              </div>
              {uploading && <UploadProgressBar pct={uploadPct} dm={dm} />}
              <input ref={editImgRef} type="file" accept="image/*" className="hidden"
                onChange={e=>{
                  const file=e.target.files?.[0]??null;
                  if(file){const err=validateImage(file);if(err){toast("error",err,6000);e.target.value="";return;}
                    setEditImgFile(file);setEditImgPreview(URL.createObjectURL(file));}
                }} />
            </>
          ) : (
            <div className={`relative w-full ${imgH} rounded-2xl overflow-hidden`}>
              {menu.image_url
                ? <Image src={menu.image_url} alt={menu.name} fill className="object-cover" sizes="448px" />
                : <MenuVisual menu={menu} large />
              }
            </div>
          )}
        </div>

        <div className={`px-5 pb-6 space-y-4 ${isKds?"max-w-2xl mx-auto":""}`}>
          {/* Name + chips + price */}
          <div className={isKds?"flex flex-col gap-3":""}>
            {editingMenu ? (
              <div className="space-y-3">
                <FormField label="Nama Menu">
                  <input type="text" value={editName} onChange={e=>setEditName(e.target.value)}
                    className={`w-full px-4 py-3 rounded-2xl text-lg font-black ${inputCls}`} />
                </FormField>
                <div className="grid grid-cols-2 gap-3">
                  <FormField label="Serve Type" hint="(opsional)">
                    <input type="text" placeholder="Hot / Ice / Blend"
                      value={editServeType} onChange={e=>setEditServeType(e.target.value)}
                      className={`w-full px-4 py-3 rounded-2xl ${inputCls}`} />
                  </FormField>
                  <FormField label="Size" hint="(opsional)">
                    <input type="text" placeholder="8oz / 12oz / 16oz"
                      value={editSize} onChange={e=>setEditSize(e.target.value)}
                      className={`w-full px-4 py-3 rounded-2xl ${inputCls}`} />
                  </FormField>
                </div>
              </div>
            ) : (
              <div className="flex justify-between items-start gap-3">
                <h2 className={`font-black leading-tight tracking-tight ${dm?"text-stone-100":"text-stone-900"} ${isKds?"text-3xl":"text-2xl"}`}>
                  {menu.name}
                </h2>
                <div className="flex flex-col items-end gap-1 shrink-0">
                  {menu.serve_type && <span className={`text-xs font-bold px-2 py-1 rounded-full ${chipCoffee}`}>{menu.serve_type}</span>}
                  {menu.size       && <span className={`text-xs font-bold px-2 py-1 rounded-full ${chipMatcha}`}>{menu.size}</span>}
                </div>
              </div>
            )}
            {editingMenu ? (
              <FormField label="Harga (Rp)">
                <input type="number" value={editPrice} onChange={e=>setEditPrice(e.target.value)}
                  className={`w-full px-4 py-3 rounded-2xl text-lg font-black ${inputCls}`} />
              </FormField>
            ) : (
              <div className={`inline-block px-4 py-1.5 rounded-xl font-black ${isKds?"text-2xl":"text-lg"}
                ${dm?"bg-amber-900/40 text-amber-300":"bg-amber-50 text-amber-900 border border-amber-200"}`}>
                Rp {menu.price?.toLocaleString("id-ID")}
              </div>
            )}
          </div>

          {/* ── Emoji (edit mode, only shown if no image) ── */}
          {editingMenu && (
            <div className="px-5 pb-2">
              <label className="block text-sm font-semibold text-stone-400 mb-1">
                Emoji Menu <span className="ml-1 text-xs font-normal text-stone-500 italic">(tampil jika tidak ada foto)</span>
              </label>
              <EmojiPickerGrid value={editEmoji} onChange={setEditEmoji} emojis={MENU_EMOJIS} dark={dm} />
            </div>
          )}

          {/* ── Variants Table (Feature #3) ── */}
          {editingMenu ? (
            <div className="space-y-2">
              <label className="block text-sm font-semibold text-stone-400">Tabel Takaran Variants</label>
              <VariantInputRows rows={editVariants} onChange={setEditVariants} dark={dm} inputCls={inputCls} />
            </div>
          ) : (menu.variants && parseVariants(menu.variants).length > 0) ? (
            <KdsSection title="Tabel Takaran" icon="📊" dm={dm}>
              <VariantsTable raw={menu.variants} dark={dm} />
            </KdsSection>
          ) : null}

          {/* ── Ingredients (Feature #2 — Markdown) ── */}
          {editingMenu ? (
            <FormField label="Bahan-Bahan" hint="(opsional)">
              <textarea value={editIngredients} onChange={e=>setEditIngredients(e.target.value)} rows={4}
                placeholder="cth: - 18g espresso&#10;- 200ml susu segar&#10;- **Gula** secukupnya"
                className={`w-full px-4 py-3 rounded-2xl ${textareaCls}`} />
              <MarkdownHint dark={dm} />
            </FormField>
          ) : menu.ingredients ? (
            <KdsSection title="Bahan-Bahan" icon="🧂" dm={dm}>
              <MdContent content={menu.ingredients} dark={dm} />
            </KdsSection>
          ) : null}

          {/* ── SOP (Feature #2 — Markdown) ── */}
          <KdsSection title="SOP Penyajian" icon="📋" dm={dm}>
            {editingMenu ? (
              <div className="space-y-1">
                <textarea value={editSop} onChange={e=>setEditSop(e.target.value)} rows={isKds?12:8}
                  className={`w-full px-3 py-2.5 rounded-xl ${textareaCls}`} />
                <MarkdownHint dark={dm} />
              </div>
            ) : (
              <MdContent content={menu.sop_text||"—"} dark={dm} />
            )}
          </KdsSection>

          {/* ── Notes (Feature #2 — Markdown) ── */}
          {editingMenu ? (
            <FormField label="Catatan Tambahan" hint="(opsional)">
              <textarea value={editNotes} onChange={e=>setEditNotes(e.target.value)} rows={3}
                placeholder="cth: Gunakan **susu full cream** untuk rasa terbaik."
                className={`w-full px-4 py-3 rounded-2xl ${textareaCls}`} />
              <MarkdownHint dark={dm} />
            </FormField>
          ) : menu.notes ? (
            <KdsSection title="Catatan" icon="💡" dm={dm}>
              <MdContent content={menu.notes} dark={dm} />
            </KdsSection>
          ) : null}

          {/* Edit actions */}
          {editingMenu && (
            <div className="flex gap-3">
              <button onClick={()=>{setEditingMenu(false);setEditImgFile(null);setEditImgPreview(null);setEditImgDeleted(false);}}
                className={`flex-1 py-3 rounded-2xl text-sm font-semibold ${btnGhost}`}>Batal</button>
              <button onClick={handleSaveEdit} disabled={editSaving||uploading}
                className={`flex-1 py-3 rounded-2xl text-sm disabled:opacity-60 ${btnMatcha}`}>
                {editSaving?"⏳ Menyimpan...":uploading?"⏳ Upload...":"💾 Simpan"}
              </button>
            </div>
          )}

          {!editingMenu && !isKds && <p className={`text-xs ${mutedText}`}>Versi dokumen: {menu.version}</p>}

          {/* Audit Log — only in normal mode */}
          {!editingMenu && !isKds && (
            <div className={`border-t pt-4 ${dividerCls}`}>
              <button onClick={()=>setAuditOpen(o=>!o)} className="w-full flex justify-between items-center text-left">
                <span className={`text-xs font-black uppercase tracking-widest ${dm?"text-stone-500":"text-stone-400"}`}>📜 Riwayat Perubahan</span>
                <span className={`text-lg transition-transform duration-300 ${auditOpen?"rotate-90":""} ${dm?"text-stone-500":"text-stone-400"}`}>›</span>
              </button>
              {auditOpen && (
                <div className="mt-3 space-y-3">
                  {auditLoading && (
                    <div className="flex items-center gap-2 py-4 justify-center">
                      <div className="w-4 h-4 rounded-full border-2 border-lime-500 border-t-transparent animate-spin" />
                      <span className={`text-xs ${mutedText}`}>Memuat riwayat...</span>
                    </div>
                  )}
                  {!auditLoading && auditLogs.length===0 && (
                    <p className={`text-xs text-center py-4 ${mutedText}`}>Belum ada riwayat perubahan.</p>
                  )}
                  {!auditLoading && auditLogs.map((log,i)=>{
                    const {icon,label,color} = auditLabel(log.action_type);
                    const date = new Date(log.created_at);
                    const dateStr = date.toLocaleDateString("id-ID",{day:"numeric",month:"short",year:"numeric"});
                    const timeStr = date.toLocaleTimeString("id-ID",{hour:"2-digit",minute:"2-digit"});
                    const changes:string[] = [];
                    if(log.action_type==="UPDATE_MENU"&&log.old_data&&log.new_data){
                      if(log.old_data.price!==log.new_data.price)
                        changes.push(`Harga: Rp ${Number(log.old_data.price).toLocaleString("id-ID")} → Rp ${Number(log.new_data.price).toLocaleString("id-ID")}`);
                      if(log.old_data.sop_text!==log.new_data.sop_text) changes.push("SOP diperbarui");
                      if(log.old_data.image_url!==log.new_data.image_url) changes.push("Foto diperbarui");
                    }
                    return (
                      <div key={log.id} className="flex gap-3">
                        <div className="flex flex-col items-center">
                          <div className={`w-7 h-7 rounded-full flex items-center justify-center text-sm shrink-0 ${dm?"bg-stone-700 border border-stone-600":"bg-stone-100 border border-stone-200"}`}>{icon}</div>
                          {i<auditLogs.length-1 && <div className={`w-px flex-1 mt-1 min-h-[16px] ${dm?"bg-stone-700":"bg-stone-200"}`} />}
                        </div>
                        <div className="pb-3 flex-1 min-w-0">
                          <div className="flex items-baseline gap-2 flex-wrap">
                            <span className={`text-xs font-bold ${color}`}>{label}</span>
                            <span className={`text-[10px] ${mutedText}`}>{dateStr} · {timeStr}</span>
                          </div>
                          {changes.length>0 && (
                            <ul className="mt-1 space-y-0.5">
                              {changes.map((c,ci)=>(
                                <li key={ci} className={`text-[11px] ${mutedText} flex items-start gap-1`}>
                                  <span className="mt-0.5 shrink-0">→</span><span>{c}</span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </>
    );
  };

  // ═══════════════════════════════════════════════════════════════
  // MENU DETAIL WRAPPER — normal mode
  // ═══════════════════════════════════════════════════════════════
  const renderMenuDetail = (menu: Menu, onBack: ()=>void) => (
    <div className={`rounded-3xl overflow-hidden ${cardCls}`}>
      {renderMenuDetailContent(menu, onBack, false)}
    </div>
  );

  // ═══════════════════════════════════════════════════════════════
  // KDS FULL SCREEN OVERLAY — Feature #1
  // ═══════════════════════════════════════════════════════════════
  const renderKdsOverlay = (menu: Menu) => (
    <div className="fixed inset-0 z-[200] flex flex-col overflow-y-auto bg-stone-950 text-stone-100"
      style={{WebkitOverflowScrolling:"touch"}}>
      {/* KDS top badge */}
      <div className="flex items-center justify-between px-5 pt-5 pb-3 border-b border-white/10 shrink-0">
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-lime-400 animate-pulse" />
          <span className="text-xs font-black uppercase tracking-widest text-lime-400">Mode KDS Barista</span>
        </div>
        <button onClick={()=>setKdsMode(false)}
          className="w-9 h-9 rounded-xl bg-stone-800 hover:bg-stone-700 border border-stone-700 flex items-center justify-center text-xl font-light transition">
          ×
        </button>
      </div>
      {/* Content — reuse same renderer with isKds=true */}
      {renderMenuDetailContent(menu, ()=>setKdsMode(false), true)}
    </div>
  );

  // ═══════════════════════════════════════════════════════════════
  // HOME TAB
  // ═══════════════════════════════════════════════════════════════
  const renderHomeTab = () => (
    <div className="space-y-4">

      {/* ── QUICK ACTION: Tombol Tambah Menu ── */}
      {!selectedMenu && !isSearching && (
        <button
          onClick={()=>{setActiveTab("add");closeMenuDetail();setSearchQuery("");}}
          className={`w-full flex items-center justify-center gap-2.5 py-3.5 rounded-2xl font-bold text-sm transition-all duration-200 active:scale-[0.98]
            ${dm
              ?"bg-gradient-to-r from-amber-900/80 to-stone-800/80 hover:from-amber-800 hover:to-stone-700 text-amber-200 border border-amber-700/40 shadow-lg"
              :"bg-gradient-to-r from-amber-800 to-stone-700 hover:from-amber-700 hover:to-stone-600 text-amber-50 shadow-lg shadow-amber-900/20"}`}>
          <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
            <path d="M12 5v14M5 12h14"/>
          </svg>
          Tambah Menu Baru
        </button>
      )}

      {/* ── SEARCH BAR ── */}
      <div className="relative">
        <span className="absolute left-4 top-1/2 -translate-y-1/2 text-xl pointer-events-none select-none">🔍</span>
        <input type="text" placeholder="Cari nama menu... (cth: americano)"
          value={searchQuery} onChange={e=>{setSearchQuery(e.target.value);closeMenuDetail();}}
          className={`w-full pl-12 pr-10 py-4 rounded-2xl text-base ${inputCls}`} />
        {isSearching && (
          <button onClick={()=>setSearchQuery("")}
            className={`absolute right-3 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full flex items-center justify-center text-sm font-bold transition
              ${dm?"bg-stone-600 text-stone-300 hover:bg-stone-500":"bg-stone-200 text-stone-600 hover:bg-stone-300"}`}>×</button>
        )}
      </div>

      {/* ── HASIL PENCARIAN ── */}
      {isSearching && (
        <>
          {searchLoading && <Spinner dark={dm} label="Mencari menu..." />}
          {!searchLoading && searchResults.length===0 && <EmptyState icon="😕" text={`Menu "${searchQuery}" tidak ditemukan.`} dark={dm} />}
          {!searchLoading && !selectedMenu && (
            <div className="space-y-3">
              {searchResults.map(m=>(
                <MenuCard key={m.id} menu={m} onSelect={()=>{setSelectedMenu(m);setEditingMenu(false);setAuditOpen(false);setKdsMode(false);}}
                  dm={dm} cardCls={cardCls} chipCoffee={chipCoffee} chipMatcha={chipMatcha} />
              ))}
            </div>
          )}
          {selectedMenu && renderMenuDetail(selectedMenu,()=>setSelectedMenu(null))}
        </>
      )}

      {/* ── KATALOG ── */}
      {!isSearching && (
        <>
          {selectedMenu && renderMenuDetail(selectedMenu,()=>setSelectedMenu(null))}
          {!selectedMenu && (
            <>
              {/* ── KATEGORI SECTION ── */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <SectionLabel text="Kategori" dark={dm} />
                  {/* Toggle Mode Edit */}
                  <button
                    onClick={()=>setIsEditMode(v=>!v)}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11px] font-bold transition-all duration-200
                      ${isEditMode
                        ? dm?"bg-amber-700 text-amber-100 shadow-md":"bg-amber-700 text-white shadow-md"
                        : dm?"bg-stone-700/60 text-stone-400 hover:bg-stone-700 hover:text-stone-200 border border-stone-600"
                             :"bg-stone-100 text-stone-400 hover:bg-stone-200 hover:text-stone-600 border border-stone-300"}`}>
                    {isEditMode ? (
                      <>
                        <svg xmlns="http://www.w3.org/2000/svg" className="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M18 6L6 18M6 6l12 12"/></svg>
                        Selesai Edit
                      </>
                    ) : (
                      <>
                        <svg xmlns="http://www.w3.org/2000/svg" className="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                        Mode Edit
                      </>
                    )}
                  </button>
                </div>

                {/* Mode Edit info banner */}
                {isEditMode && (
                  <div className={`flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold mb-2
                    ${dm?"bg-amber-900/40 text-amber-300 border border-amber-700/40":"bg-amber-50 text-amber-800 border border-amber-200"}`}>
                    <svg xmlns="http://www.w3.org/2000/svg" className="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10"/><path d="M12 8v4M12 16h.01"/></svg>
                    Mode Edit aktif. Tap ✏️ untuk edit, 🗑️ untuk hapus.
                  </div>
                )}

                {/* Chip list kategori */}
                <div className="flex flex-wrap gap-2">
                  {categories.length===0 && <p className={`text-sm ${mutedText}`}>Memuat...</p>}
                  {categories.map(cat=>(
                    <div key={cat.id} className="flex items-center gap-0.5">
                      {/* Chip nama — nonaktif klik saat edit mode */}
                      <button
                        onClick={()=>setSelectedCategory(selectedCategory?.id===cat.id?null:cat)}
                        className={`px-3 py-1.5 text-sm transition-all duration-150
                          ${isEditMode ? "rounded-l-xl " : "rounded-xl "}
                          ${selectedCategory?.id===cat.id?btnCoffee:btnGhost}`}>
                        {cat.name}
                      </button>
                      {/* Tombol edit & hapus — hanya di mode edit */}
                      {isEditMode && (
                        <div className="flex">
                          <button onClick={()=>handleEditCategory(cat)} disabled={catCrudLoading}
                            className={`h-full px-2 py-1.5 text-xs transition
                              ${dm?"bg-stone-700 hover:bg-amber-800 text-stone-300 hover:text-amber-200":"bg-stone-200 hover:bg-amber-100 text-stone-500 hover:text-amber-700 border-y border-stone-300"}`}>
                            ✏️
                          </button>
                          <button onClick={()=>handleDeleteCategory(cat)} disabled={catCrudLoading}
                            className={`h-full px-2 py-1.5 rounded-r-xl text-xs transition
                              ${dm?"bg-stone-700 hover:bg-rose-900 text-stone-300 hover:text-rose-300":"bg-stone-200 hover:bg-rose-100 text-stone-500 hover:text-rose-600 border border-l-0 border-stone-300"}`}>
                            🗑️
                          </button>
                        </div>
                      )}
                      {/* Chip normal tanpa tombol — rounded full */}
                      {!isEditMode && null}
                    </div>
                  ))}
                  {/* Tombol Tambah Kategori — hanya di mode edit */}
                  {isEditMode && (
                    <button onClick={handleAddCategory} disabled={catCrudLoading}
                      className={`px-3 py-1.5 rounded-xl text-sm font-bold flex items-center gap-1 transition
                        ${dm?"bg-lime-900/60 hover:bg-lime-800 text-lime-300 border border-lime-700/50"
                            :"bg-lime-50 hover:bg-lime-100 text-lime-700 border border-lime-300"}`}>
                      <svg xmlns="http://www.w3.org/2000/svg" className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M12 5v14M5 12h14"/></svg>
                      Kategori
                    </button>
                  )}
                </div>
              </div>

              {/* ── SUB-KATEGORI SECTION ── */}
              {selectedCategory && subCategories.length>0 && (
                <div>
                  <SectionLabel text="Sub-Kategori" dark={dm} />
                  <div className="flex flex-wrap gap-2 mt-2">
                    {subCategories.map(sub=>(
                      <div key={sub.id} className="flex items-center gap-0.5">
                        <button
                          onClick={()=>setSelectedSubCategory(selectedSubCategory?.id===sub.id?null:sub)}
                          className={`px-3 py-1.5 text-sm transition-all duration-150
                            ${isEditMode ? "rounded-l-xl " : "rounded-xl "}
                            ${selectedSubCategory?.id===sub.id?btnMatcha:btnGhost}`}>
                          {sub.name}
                        </button>
                        {isEditMode && (
                          <div className="flex">
                            <button onClick={()=>handleEditSubCategory(sub)} disabled={catCrudLoading}
                              className={`h-full px-2 py-1.5 text-xs transition
                                ${dm?"bg-stone-700 hover:bg-amber-800 text-stone-300 hover:text-amber-200":"bg-stone-200 hover:bg-amber-100 text-stone-500 hover:text-amber-700 border-y border-stone-300"}`}>
                              ✏️
                            </button>
                            <button onClick={()=>handleDeleteSubCategory(sub)} disabled={catCrudLoading}
                              className={`h-full px-2 py-1.5 rounded-r-xl text-xs transition
                                ${dm?"bg-stone-700 hover:bg-rose-900 text-stone-300 hover:text-rose-300":"bg-stone-200 hover:bg-rose-100 text-stone-500 hover:text-rose-600 border border-l-0 border-stone-300"}`}>
                              🗑️
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                    {isEditMode && (
                      <button onClick={handleAddSubCategoryEditMode} disabled={catCrudLoading}
                        className={`px-3 py-1.5 rounded-xl text-sm font-bold flex items-center gap-1 transition
                          ${dm?"bg-lime-900/60 hover:bg-lime-800 text-lime-300 border border-lime-700/50"
                              :"bg-lime-50 hover:bg-lime-100 text-lime-700 border border-lime-300"}`}>
                        <svg xmlns="http://www.w3.org/2000/svg" className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M12 5v14M5 12h14"/></svg>
                        Sub-Kategori
                      </button>
                    )}
                  </div>
                </div>
              )}
              {/* Sub-kategori kosong tapi selectedCategory ada + edit mode — tampil tombol tambah */}
              {selectedCategory && subCategories.length===0 && isEditMode && (
                <div>
                  <SectionLabel text="Sub-Kategori" dark={dm} />
                  <div className="flex flex-wrap gap-2 mt-2">
                    <button onClick={handleAddSubCategoryEditMode} disabled={catCrudLoading}
                      className={`px-3 py-1.5 rounded-xl text-sm font-bold flex items-center gap-1 transition
                        ${dm?"bg-lime-900/60 hover:bg-lime-800 text-lime-300 border border-lime-700/50"
                            :"bg-lime-50 hover:bg-lime-100 text-lime-700 border border-lime-300"}`}>
                      <svg xmlns="http://www.w3.org/2000/svg" className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M12 5v14M5 12h14"/></svg>
                      Tambah Sub-Kategori
                    </button>
                  </div>
                </div>
              )}

              {/* ── MENU LIST ── */}
              {catalogLoading && <Spinner dark={dm} label="Memuat menu..." />}
              {!catalogLoading && catalogMenus.length>0 && (
                <div className="space-y-3">
                  <SectionLabel text={`Menu — ${catalogMenus.length}${catalogHasMore?` dari ${catalogTotal}`:""} item`} dark={dm} />
                  {catalogMenus.map(m=>(
                    <MenuCard key={m.id} menu={m}
                      onSelect={()=>{setSelectedMenu(m);setEditingMenu(false);setAuditOpen(false);setKdsMode(false);}}
                      dm={dm} cardCls={cardCls} chipCoffee={chipCoffee} chipMatcha={chipMatcha} />
                  ))}
                  {catalogHasMore && (
                    <button onClick={loadMoreMenus} disabled={catalogLoadingMore}
                      className={`w-full py-3 rounded-2xl text-sm font-bold disabled:opacity-60 ${btnGhost}`}>
                      {catalogLoadingMore
                        ? <span className="flex items-center justify-center gap-2"><span className="w-4 h-4 rounded-full border-2 border-current border-t-transparent animate-spin" />Memuat...</span>
                        : `⬇ Tampilkan ${Math.min(MENUS_PER_PAGE,catalogTotal-catalogMenus.length)} menu lagi`}
                    </button>
                  )}
                </div>
              )}
              {!catalogLoading && selectedSubCategory && catalogMenus.length===0 && (
                <EmptyState icon="📭" text="Belum ada menu di sub-kategori ini." dark={dm} />
              )}
              {!selectedCategory && (
                <div className={`rounded-3xl p-8 text-center ${dm?"bg-white/[0.03] border border-white/10":"bg-white/60 border border-stone-200"}`}>
                  <div className="text-5xl mb-3">☕</div>
                  <p className={`font-bold text-base ${dm?"text-stone-300":"text-stone-700"}`}>Pilih kategori untuk mulai menjelajah</p>
                  <p className={`text-sm mt-1 ${mutedText}`}>atau gunakan search bar di atas</p>
                </div>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
  // ═══════════════════════════════════════════════════════════════
  // SOP TAB
  // ═══════════════════════════════════════════════════════════════
  const renderSopTab = () => {
    // ── helpers for icon/color by title keyword ──
    const sopMeta = (title: string, customIcon?: string): { icon: string; accent: string; bg: string } => {
      if (customIcon) {
        // keep accent/bg from keyword, just override icon
      }
      const t = title.toLowerCase();
      if (t.includes("opening")||t.includes("buka"))
        return { icon:customIcon||"🌅", accent:dm?"text-amber-300":"text-amber-800", bg:dm?"bg-amber-900/30 border-amber-700/40":"bg-amber-50 border-amber-200" };
      if (t.includes("closing")||t.includes("tutup"))
        return { icon:customIcon||"🌙", accent:dm?"text-indigo-300":"text-indigo-700", bg:dm?"bg-indigo-900/30 border-indigo-700/40":"bg-indigo-50 border-indigo-200" };
      if (t.includes("kebersihan")||t.includes("clean")||t.includes("sanitasi"))
        return { icon:customIcon||"🧹", accent:dm?"text-sky-300":"text-sky-700", bg:dm?"bg-sky-900/30 border-sky-700/40":"bg-sky-50 border-sky-200" };
      if (t.includes("keamanan")||t.includes("safety")||t.includes("k3"))
        return { icon:customIcon||"⛑️", accent:dm?"text-rose-300":"text-rose-700", bg:dm?"bg-rose-900/30 border-rose-700/40":"bg-rose-50 border-rose-200" };
      if (t.includes("kopi")||t.includes("coffee")||t.includes("espresso")||t.includes("brew"))
        return { icon:customIcon||"☕", accent:dm?"text-amber-400":"text-amber-900", bg:dm?"bg-amber-900/30 border-amber-700/40":"bg-amber-50 border-amber-200" };
      if (t.includes("bar")||t.includes("service")||t.includes("layanan"))
        return { icon:customIcon||"🍸", accent:dm?"text-lime-300":"text-lime-700", bg:dm?"bg-lime-900/30 border-lime-700/40":"bg-lime-50 border-lime-200" };
      return { icon:customIcon||"📄", accent:dm?"text-stone-300":"text-stone-700", bg:dm?"bg-stone-800/50 border-stone-700":"bg-white border-stone-200" };
    };

    return (
      <div className="space-y-4">

        {/* ── SOP Full Screen Overlay ── */}
        {sopFullScreen && (
          <div className="fixed inset-0 z-[200] flex flex-col bg-stone-950 text-stone-100 overflow-y-auto"
            style={{WebkitOverflowScrolling:"touch"}}>
            {/* Header bar */}
            <div className="shrink-0 sticky top-0 z-10 flex items-center justify-between gap-3 px-5 pt-5 pb-4 border-b border-white/10 bg-stone-950/95 backdrop-blur-xl">
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-2 h-2 rounded-full bg-lime-400 animate-pulse shrink-0" />
                <div className="min-w-0">
                  <p className="text-[10px] font-black uppercase tracking-widest text-lime-400 mb-0.5">Mode Baca SOP</p>
                  <h2 className="text-base font-black text-stone-100 leading-tight truncate">
                    {sopMeta(sopFullScreen.title, sopFullScreen.icon||undefined).icon} {sopFullScreen.title}
                  </h2>
                </div>
              </div>
              <button onClick={()=>setSopFullScreen(null)}
                className="shrink-0 w-9 h-9 rounded-xl bg-stone-800 hover:bg-stone-700 border border-stone-700 flex items-center justify-center text-xl font-light transition">
                ×
              </button>
            </div>
            {/* Content */}
            <div className="flex-1 px-5 py-6 max-w-2xl mx-auto w-full">
              <div className={`rounded-2xl p-6 border bg-stone-900/80 border-stone-700`}>
                <MdContent content={sopFullScreen.content} dark={true} />
              </div>
              <p className="text-center text-xs text-stone-600 mt-6">Tap × di atas untuk kembali</p>
            </div>
          </div>
        )}

        {/* ── Top bar ── */}
        <div className="flex justify-between items-center">
          <p className={`text-sm ${mutedText}`}>Panduan SOP umum untuk seluruh karyawan kafe.</p>
          <button onClick={()=>openSopModal("add")}
            className={`shrink-0 px-4 py-2 rounded-xl text-xs font-bold ${btnMatcha}`}>+ Tambah</button>
        </div>

        {sopLoading && <Spinner dark={dm} label="Memuat SOP..." />}
        {!sopLoading && generalSops.length===0 && <EmptyState icon="📭" text="Belum ada SOP umum terdaftar." dark={dm} />}

        {/* ── SOP Card List ── */}
        <div className="space-y-3">
          {generalSops.map(sop => {
            const { icon, accent, bg } = sopMeta(sop.title, sop.icon||undefined);
            const isExpanded = expandedSopId === sop.id;
            return (
              <div key={sop.id}
                className={`rounded-2xl overflow-hidden border transition-all duration-200 ${bg}`}>

                {/* Card header row */}
                <div className="flex items-stretch">
                  {/* Accent left bar */}
                  <div className={`w-1 shrink-0 ${accent.replace("text-","bg-").split(" ")[0]} opacity-70`} />

                  {/* Toggle button */}
                  <button onClick={()=>setExpandedSopId(isExpanded?null:sop.id)}
                    className="flex-1 flex items-center gap-3 px-4 py-4 text-left min-w-0">
                    <span className="text-2xl shrink-0 select-none">{icon}</span>
                    <div className="flex-1 min-w-0">
                      <p className={`font-bold text-sm leading-tight ${dm?"text-stone-100":"text-stone-900"}`}>{sop.title}</p>
                      {!isExpanded && (
                        <p className={`text-xs mt-0.5 truncate ${mutedText}`}>
                          {sop.content.replace(/[*#_`>\-]/g,"").slice(0,60)}…
                        </p>
                      )}
                    </div>
                    <svg xmlns="http://www.w3.org/2000/svg"
                      className={`w-4 h-4 shrink-0 transition-transform duration-300 ${isExpanded?"rotate-90":"rotate-0"} ${accent}`}
                      viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                      <path d="M9 18l6-6-6-6"/>
                    </svg>
                  </button>

                  {/* Action buttons */}
                  <div className="flex items-center gap-1 pr-3">
                    {/* Full Screen */}
                    <button onClick={()=>setSopFullScreen(sop)}
                      title="Mode Baca Penuh"
                      className={`w-8 h-8 rounded-xl flex items-center justify-center transition
                        ${dm?"bg-stone-700/60 hover:bg-lime-800 text-stone-400 hover:text-lime-200":"bg-white/60 hover:bg-lime-100 text-stone-400 hover:text-lime-700 border border-stone-200"}`}>
                      <svg xmlns="http://www.w3.org/2000/svg" className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                        <path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"/>
                      </svg>
                    </button>
                    <button onClick={()=>openSopModal("edit",sop)}
                      className={`w-8 h-8 rounded-xl flex items-center justify-center text-sm transition
                        ${dm?"bg-stone-700/60 hover:bg-amber-900 text-stone-400 hover:text-amber-200":"bg-white/60 hover:bg-amber-100 text-stone-400 hover:text-amber-700 border border-stone-200"}`}>✏️</button>
                    <button onClick={()=>handleDeleteSop(sop)}
                      className={`w-8 h-8 rounded-xl flex items-center justify-center text-sm transition
                        ${dm?"bg-stone-700/60 hover:bg-rose-900 text-stone-400 hover:text-rose-300":"bg-white/60 hover:bg-rose-50 text-stone-400 hover:text-rose-600 border border-stone-200"}`}>🗑️</button>
                  </div>
                </div>

                {/* Expanded content */}
                {isExpanded && (
                  <div className={`px-5 pb-5 pt-3 border-t ${dm?"border-white/10":"border-stone-200/70"}`}>
                    <MdContent content={sop.content} dark={dm} />
                    <button onClick={()=>setSopFullScreen(sop)}
                      className={`mt-4 w-full py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition border-2 border-dashed
                        ${dm?"border-lime-800 text-lime-500 hover:bg-lime-900/30":"border-lime-400 text-lime-700 hover:bg-lime-50"}`}>
                      <svg xmlns="http://www.w3.org/2000/svg" className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                        <path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"/>
                      </svg>
                      Buka Mode Baca Penuh
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* ── Add/Edit SOP Modal ── */}
        {sopModal && (
          <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center px-4 pb-4">
            <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={()=>setSopModal(null)} />
            <div className={`relative w-full max-w-md rounded-3xl p-5 space-y-4 z-10 shadow-2xl
              ${dm?"bg-stone-900 border border-stone-700":"bg-white border border-stone-200"}`}>
              <div className="flex justify-between items-center">
                <h3 className={`font-black text-lg ${dm?"text-stone-100":"text-stone-900"}`}>
                  {sopModal.mode==="add"?"➕ Tambah SOP Baru":"✏️ Edit SOP"}
                </h3>
                <button onClick={()=>setSopModal(null)} className={`text-2xl leading-none ${mutedText} hover:opacity-70`}>×</button>
              </div>
              <div>
                <label className="block text-sm font-semibold text-stone-400 mb-2">Ikon SOP</label>
                <EmojiPickerGrid value={sopFormIcon} onChange={setSopFormIcon} emojis={SOP_EMOJIS} dark={dm} />
              </div>
              <FormField label="Judul SOP *">
                <input type="text" placeholder="cth: SOP Opening Bar"
                  value={sopFormTitle} onChange={e=>setSopFormTitle(e.target.value)}
                  className={`w-full px-4 py-3 rounded-2xl ${inputCls}`} />
              </FormField>
              <FormField label="Konten / Langkah-Langkah">
                <textarea
                  placeholder={"cth:\n1. Nyalakan mesin espresso\n2. Bilas portafilter\n- Periksa kebersihan group head\n\n**Catatan:** Selalu gunakan air filter."}
                  value={sopFormContent} onChange={e=>setSopFormContent(e.target.value)}
                  rows={10} className={`w-full px-4 py-3 rounded-2xl ${textareaCls}`} />
                <MarkdownHint dark={dm} />
              </FormField>
              <div className="flex gap-3">
                <button onClick={()=>setSopModal(null)} className={`flex-1 py-3 rounded-2xl text-sm font-semibold ${btnGhost}`}>Batal</button>
                <button onClick={handleSopSave} disabled={sopSaving}
                  className={`flex-1 py-3 rounded-2xl text-sm disabled:opacity-60 ${btnCoffee}`}>
                  {sopSaving?"⏳ Menyimpan...":"💾 Simpan"}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  };
  // ═══════════════════════════════════════════════════════════════
  // ADD MENU TAB
  // ═══════════════════════════════════════════════════════════════
  const renderAddTab = () => (
    <div ref={addFormTopRef} className="space-y-5 scroll-mt-28">
      <p className={`text-sm ${mutedText}`}>Form dilindungi PIN Admin. PIN diminta saat menekan tombol simpan.</p>
      <div className="space-y-4">

        {/* Kategori + inline tambah kategori */}
        <div className="space-y-2">
          <div className="flex items-end gap-2">
            <div className="flex-1">
              <FormField label="Kategori *">
                <select value={addCategoryId} onChange={e=>{setAddCategoryId(e.target.value);setIsBeverageOverride(null);}}
                  className={`w-full px-4 py-3 rounded-2xl ${inputCls}`}>
                  <option value="">-- Pilih Kategori --</option>
                  {addCategories.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </FormField>
            </div>
            <button
              onClick={()=>{if(!checkPin()) return; setShowAddCatInForm(v=>!v); setNewCatNameInForm("");}}
              title="Tambah kategori baru"
              className={`mb-0.5 h-[50px] w-[50px] shrink-0 rounded-2xl text-xl font-bold flex items-center justify-center transition ${showAddCatInForm?btnMatcha:btnGhost}`}>+</button>
          </div>
          {showAddCatInForm && (
            <div className={`rounded-2xl p-4 space-y-3 border ${dm?"bg-stone-800/60 border-stone-700":"bg-amber-50 border-amber-200"}`}>
              <p className={`text-xs font-bold ${dm?"text-amber-400":"text-amber-700"}`}>➕ Tambah Kategori Baru</p>
              <div className="flex gap-2">
                <input type="text" placeholder="cth: Beverages, Main Course..."
                  value={newCatNameInForm} onChange={e=>setNewCatNameInForm(e.target.value)}
                  onKeyDown={e=>e.key==="Enter"&&handleAddCategoryInForm()}
                  className={`flex-1 px-4 py-2.5 rounded-xl text-sm ${inputCls}`} autoFocus />
                <button onClick={handleAddCategoryInForm} disabled={addCatInFormLoading}
                  className={`px-4 py-2.5 rounded-xl text-sm font-bold disabled:opacity-60 ${btnMatcha}`}>
                  {addCatInFormLoading?"...":"Simpan"}
                </button>
                <button onClick={()=>{setShowAddCatInForm(false);setNewCatNameInForm("");}}
                  className={`px-3 py-2.5 rounded-xl text-sm font-bold ${btnGhost}`}>✕</button>
              </div>
            </div>
          )}
        </div>

        {addCategoryId && (
          <div className="flex items-center gap-2 flex-wrap">
            {/* Badge info — klik untuk toggle manual */}
            <button
              type="button"
              onClick={()=>setIsBeverageOverride(v => v === null ? !isBeverageCategory(addSelectedCategoryName) : !v)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold w-fit transition-all active:scale-95
                ${addIsBeverage
                  ? dm?"bg-sky-900/50 text-sky-300 border border-sky-700/50 hover:bg-sky-800/60":"bg-sky-50 text-sky-700 border border-sky-200 hover:bg-sky-100"
                  : dm?"bg-orange-900/50 text-orange-300 border border-orange-700/50 hover:bg-orange-800/60":"bg-orange-50 text-orange-700 border border-orange-200 hover:bg-orange-100"}`}>
              <span>{addIsBeverage?"🥤":"🍽️"}</span>
              <span>{addIsBeverage?"Minuman — Serve Type & Size aktif":"Makanan — Serve Type & Size disembunyikan"}</span>
              <span className={`ml-1 text-[10px] opacity-60`}>▼ tap ganti</span>
            </button>
            {/* Indikator jika override aktif */}
            {isBeverageOverride !== null && (
              <button
                onClick={()=>setIsBeverageOverride(null)}
                className={`text-[10px] px-2 py-1 rounded-lg font-semibold transition
                  ${dm?"bg-amber-900/40 text-amber-400 border border-amber-700/40 hover:bg-amber-900":"bg-amber-50 text-amber-700 border border-amber-200 hover:bg-amber-100"}`}>
                ↺ reset ke otomatis
              </button>
            )}
          </div>
        )}

        {/* Sub-Kategori + inline add */}
        {addCategoryId ? (
          <div className="space-y-2">
            <div className="flex items-end gap-2">
              <div className="flex-1">
                <FormField label="Sub-Kategori *">
                  <select value={addSubCategoryId} onChange={e=>setAddSubCategoryId(e.target.value)}
                    className={`w-full px-4 py-3 rounded-2xl ${inputCls}`}>
                    <option value="">-- Pilih Sub-Kategori --</option>
                    {addSubCategories.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                </FormField>
              </div>
              <button onClick={()=>{if(!checkPin()) return;setShowAddSubCat(v=>!v);setNewSubCatName("");}}
                title="Tambah sub-kategori baru"
                className={`mb-0.5 h-[50px] w-[50px] shrink-0 rounded-2xl text-xl font-bold flex items-center justify-center transition ${showAddSubCat?btnMatcha:btnGhost}`}>+</button>
            </div>
            {showAddSubCat && (
              <div className={`rounded-2xl p-4 space-y-3 border ${dm?"bg-stone-800/60 border-stone-700":"bg-lime-50 border-lime-200"}`}>
                <p className={`text-xs font-bold ${dm?"text-lime-400":"text-lime-700"}`}>➕ Tambah Sub-Kategori Baru untuk "{addSelectedCategoryName}"</p>
                <div className="flex gap-2">
                  <input type="text" placeholder="cth: Pasta, Salad, Signature..."
                    value={newSubCatName} onChange={e=>setNewSubCatName(e.target.value)}
                    onKeyDown={e=>e.key==="Enter"&&handleAddSubCategory()}
                    className={`flex-1 px-4 py-2.5 rounded-xl text-sm ${inputCls}`} autoFocus />
                  <button onClick={handleAddSubCategory} disabled={addSubCatLoading}
                    className={`px-4 py-2.5 rounded-xl text-sm font-bold disabled:opacity-60 ${btnMatcha}`}>
                    {addSubCatLoading?"...":"Simpan"}
                  </button>
                  <button onClick={()=>{setShowAddSubCat(false);setNewSubCatName("");}}
                    className={`px-3 py-2.5 rounded-xl text-sm font-bold ${btnGhost}`}>✕</button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <FormField label="Sub-Kategori *">
            <select disabled className={`w-full px-4 py-3 rounded-2xl opacity-40 ${inputCls}`}>
              <option>-- Pilih Kategori terlebih dahulu --</option>
            </select>
          </FormField>
        )}

        {/* Nama Menu */}
        <FormField label="Nama Menu *">
          <input type="text" placeholder="cth: Caramel Macchiato / Croissant Butter"
            value={addForm.name} onChange={e=>setAddForm({...addForm,name:e.target.value})}
            className={`w-full px-4 py-3 rounded-2xl ${inputCls}`} />
        </FormField>

        {/* Serve Type & Size — beverage only */}
        <AnimatedField show={addIsBeverage}>
          <div className="grid grid-cols-2 gap-3">
            <FormField label="Serve Type" hint="(opsional)">
              <input type="text" placeholder="Hot / Ice / Blend"
                value={addForm.serve_type} onChange={e=>setAddForm({...addForm,serve_type:e.target.value})}
                className={`w-full px-4 py-3 rounded-2xl ${inputCls}`} />
            </FormField>
            <FormField label="Size" hint="(opsional)">
              <input type="text" placeholder="8oz / 12oz / 16oz"
                value={addForm.size} onChange={e=>setAddForm({...addForm,size:e.target.value})}
                className={`w-full px-4 py-3 rounded-2xl ${inputCls}`} />
            </FormField>
          </div>
        </AnimatedField>

        {/* Harga */}
        <FormField label="Harga (Rp) *">
          <input type="number" placeholder="cth: 28000"
            value={addForm.price} onChange={e=>setAddForm({...addForm,price:e.target.value})}
            className={`w-full px-4 py-3 rounded-2xl ${inputCls}`} />
        </FormField>

        {/* Tabel Takaran — Feature #3 */}
        <div className="space-y-2">
          <label className="block text-sm font-semibold text-stone-400">
            Tabel Takaran Variants <span className="ml-1 text-xs font-normal text-stone-500 italic">(opsional)</span>
          </label>
          <VariantInputRows rows={addVariants} onChange={setAddVariants} dark={dm} inputCls={inputCls} />
        </div>

        {/* Emoji fallback — shown when no foto */}
        <div>
          <label className="block text-sm font-semibold text-stone-400 mb-1">
            Emoji Menu <span className="ml-1 text-xs font-normal text-stone-500 italic">(opsional, tampil jika tidak ada foto)</span>
          </label>
          <EmojiPickerGrid value={addEmoji} onChange={setAddEmoji} emojis={MENU_EMOJIS} dark={dm} />
        </div>

        {/* Foto */}
        <FormField label="Foto Menu" hint="(opsional — prioritas di atas emoji)">
          <label className={`flex flex-col items-center justify-center gap-2 w-full rounded-2xl border-2 border-dashed cursor-pointer transition
            ${dm?"border-stone-600 hover:border-lime-600 bg-stone-800/40":"border-stone-300 hover:border-lime-500 bg-stone-50"}`}>
            {addImgPreview ? (
              <div className="relative w-full h-44 rounded-xl overflow-hidden">
                <Image src={addImgPreview} alt="preview" fill className="object-cover" sizes="448px" />
                <div className={`absolute inset-0 flex items-center justify-center opacity-0 hover:opacity-100 transition ${dm?"bg-black/60":"bg-black/40"}`}>
                  <span className="text-white text-xs font-bold">Ganti Foto</span>
                </div>
              </div>
            ) : (
              <div className="py-8 flex flex-col items-center gap-2">
                <span className="text-4xl">📷</span>
                <span className={`text-sm font-semibold ${mutedText}`}>Tap untuk upload foto menu</span>
                <span className={`text-xs ${mutedText}`}>JPG · PNG · WEBP · Maks {MAX_FILE_MB} MB</span>
              </div>
            )}
            <input type="file" accept="image/*" className="hidden"
              onChange={e=>{
                const file=e.target.files?.[0]??null;
                if(file){const err=validateImage(file);if(err){toast("error",err,6000);e.target.value="";return;}}
                setAddImgFile(file);
                setAddImgPreview(file?URL.createObjectURL(file):null);
              }} />
          </label>
          {uploading && <UploadProgressBar pct={uploadPct} dm={dm} />}
        </FormField>

        {/* Bahan — Feature #2 Markdown */}
        <FormField label="Bahan-Bahan" hint="(opsional)">
          <textarea
            placeholder={"cth:\n- 18g espresso\n- 200ml susu segar\n- **Gula** secukupnya"}
            value={addForm.ingredients} onChange={e=>setAddForm({...addForm,ingredients:e.target.value})}
            rows={4} className={`w-full px-4 py-3 rounded-2xl ${textareaCls}`} />
          <MarkdownHint dark={dm} />
        </FormField>

        {/* SOP — Feature #2 Markdown */}
        <FormField label="SOP Penyajian" hint="(opsional)">
          <textarea
            placeholder={addIsBeverage
              ?"cth: 1. Timbang espresso 2. Extrak shot 3. Steam susu..."
              :"cth: 1. Tata plating 2. Siapkan garnish 3. Sajikan hangat..."}
            value={addForm.sop_text} onChange={e=>setAddForm({...addForm,sop_text:e.target.value})}
            rows={6} className={`w-full px-4 py-3 rounded-2xl ${textareaCls}`} />
          <MarkdownHint dark={dm} />
        </FormField>

        {/* Catatan — Feature #2 Markdown */}
        <FormField label="Catatan Tambahan" hint="(opsional)">
          <textarea
            placeholder="cth: Gunakan **susu full cream** untuk rasa terbaik."
            value={addForm.notes} onChange={e=>setAddForm({...addForm,notes:e.target.value})}
            rows={3} className={`w-full px-4 py-3 rounded-2xl ${textareaCls}`} />
          <MarkdownHint dark={dm} />
        </FormField>

        <button onClick={handleAddMenu} disabled={addLoading||uploading}
          className={`w-full py-4 rounded-2xl font-bold text-base disabled:opacity-60 ${btnCoffee}`}>
          {addLoading?"⏳ Menyimpan...":uploading?"⏳ Mengupload foto...":"➕ Tambah Menu Baru"}
        </button>
      </div>
    </div>
  );

  // ═══════════════════════════════════════════════════════════════
  // LAYOUT
  // ═══════════════════════════════════════════════════════════════
  const tabs: {id:Tab;label:string;icon:string}[] = [
    {id:"home",label:"Beranda",  icon:"🏠"},
    {id:"sop",  label:"SOP Umum",icon:"📋"},
    {id:"add",  label:"Tambah",  icon:"➕"},
  ];

  return (
    <div className={`min-h-screen ${pageBg} transition-colors duration-300`}>
      <style>{`@keyframes toastIn{from{opacity:0;transform:translateY(-10px) scale(.96)}to{opacity:1;transform:translateY(0) scale(1)}}`}</style>

      {/* Toast */}
      <ToastStack toasts={toasts} remove={removeToast} />

      {/* KDS Full Screen Overlay — Feature #1 */}
      {kdsMode && selectedMenu && renderKdsOverlay(selectedMenu)}

      {/* Ambient blobs */}
      <div className="fixed inset-0 overflow-hidden pointer-events-none z-0">
        <div className={`absolute -top-40 -right-40 w-96 h-96 rounded-full blur-3xl opacity-25 ${dm?"bg-amber-900":"bg-amber-200"}`} />
        <div className={`absolute top-1/3 -left-32 w-80 h-80 rounded-full blur-3xl opacity-20 ${dm?"bg-lime-900":"bg-lime-200"}`} />
        <div className={`absolute -bottom-40 right-1/3 w-72 h-72 rounded-full blur-3xl opacity-15 ${dm?"bg-stone-700":"bg-stone-300"}`} />
      </div>

      <div className="relative z-10 max-w-md mx-auto min-h-screen flex flex-col pb-28">

        {/* ── STICKY HEADER (redesigned) ── */}
        <header className={`sticky top-0 z-20
          ${dm?"bg-stone-950/90 backdrop-blur-2xl border-b border-white/[0.06]"
              :"bg-white/90 backdrop-blur-2xl border-b border-stone-200/80 shadow-sm"}`}>

          {/* Top row — logo + dark mode toggle */}
          <div className={`px-5 pt-4 pb-3 flex items-center justify-between gap-3`}>
            {/* Logo block */}
            <div className="flex items-center gap-3 min-w-0">
              <div className={`w-9 h-9 rounded-xl flex items-center justify-center text-xl shrink-0 shadow-md
                ${dm?"bg-gradient-to-br from-amber-800 to-stone-700":"bg-gradient-to-br from-amber-700 to-amber-900"}`}>
                ☕
              </div>
              <div className="min-w-0">
                <h1 className="leading-none">
                  <span className={`text-[11px] font-bold uppercase tracking-[0.2em] block mb-0.5 ${dm?"text-stone-500":"text-stone-400"}`}>
                    Menu & SOP
                  </span>
                  <span className={`text-lg font-black tracking-tight ${dm?"text-amber-400":"text-amber-800"}`}>
                    21 Kafe
                  </span>
                </h1>
              </div>
            </div>

            {/* Right controls */}
            <div className="flex items-center gap-2 shrink-0">
              
              {/* Dark mode toggle */}
              <button onClick={()=>setDarkMode(!dm)} aria-label="Toggle dark mode"
                className={`relative h-8 w-[3.25rem] rounded-full transition-all duration-300 focus:outline-none shadow-inner
                  ${dm?"bg-gradient-to-r from-lime-800 to-green-900":"bg-gradient-to-r from-stone-300 to-stone-400"}`}>
                <span className={`absolute top-1 w-6 h-6 rounded-full bg-white shadow-md flex items-center justify-center text-sm transition-all duration-300
                  ${dm?"left-[calc(100%-1.75rem)]":"left-1"}`}>
                  {dm?"🌙":"☀️"}
                </span>
              </button>
            </div>
          </div>

          {/* Bottom row — tab navigation */}
          <nav className={`flex border-t ${dm?"border-white/[0.05]":"border-stone-100"}`}>
            {tabs.map(tab=>(
              <button key={tab.id}
                onClick={()=>{setActiveTab(tab.id);closeMenuDetail();setSearchQuery("");setIsEditMode(false);}}
                className={`flex-1 flex flex-col items-center gap-0.5 pb-3 pt-2.5 text-[11px] font-bold transition-all duration-200 relative
                  ${activeTab===tab.id?tabActive:tabInactive}`}>
                <span className="text-[18px] leading-none">{tab.icon}</span>
                <span className="tracking-wide">{tab.label}</span>
                {activeTab===tab.id && (
                  <span className={`absolute bottom-0 left-1/2 -translate-x-1/2 w-6 h-0.5 rounded-full ${dm?"bg-lime-400":"bg-lime-600"}`} />
                )}
              </button>
            ))}
          </nav>
        </header>

        {/* CONTENT */}
        <main className="flex-1 px-4 py-5">
          {activeTab==="home" && renderHomeTab()}
          {activeTab==="sop"  && renderSopTab()}
          {activeTab==="add"  && renderAddTab()}
        </main>
      </div>
    </div>
  );
}