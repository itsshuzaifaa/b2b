'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Mail,
  Phone,
  MessageSquare,
  Users,
  Copy,
  Check,
  Download,
  Search,
  SlidersHorizontal,
  ShieldCheck,
  ExternalLink,
  RefreshCw,
  Share2,
  Clock,
  CheckCircle2,
  Eye,
  X,
  ChevronDown,
  RotateCcw,
} from 'lucide-react';
import type { CampaignLead, CampaignSyncStatus } from '@/lib/campaigns/campaign-store';
import { useAdminPermissions } from '@/app/site-admin/SiteAdminClientShell';

type SortOption =
  | 'date_desc'
  | 'date_asc'
  | 'listings_desc'
  | 'listings_asc'
  | 'company_asc'
  | 'tier_desc';

type ListingsFilter = 'all' | 'has_listings' | 'no_listings';
type ContactFilter = 'all' | 'has_whatsapp' | 'missing_whatsapp';

const TIER_WEIGHT: Record<string, number> = {
  gold: 3,
  silver: 2,
  bronze: 1,
};

function getTierBadgeClasses(tier: string): string {
  switch (tier.toLowerCase()) {
    case 'gold':
      return 'bg-amber-100 text-amber-800 border border-amber-300';
    case 'silver':
      return 'bg-slate-100 text-slate-700 border border-slate-300';
    case 'bronze':
    default:
      return 'bg-orange-100 text-orange-800 border border-orange-300';
  }
}

export default function SiteAdminCampaignsPage() {
  const { requirePermission } = useAdminPermissions();
  const [leads, setLeads] = useState<CampaignLead[]>([]);
  const [syncStatus, setSyncStatus] = useState<CampaignSyncStatus>({
    isSynced: true,
    pendingCount: 0,
  });
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);

  // Filters & Sorting
  const [searchQuery, setSearchQuery] = useState('');
  const [tierFilter, setTierFilter] = useState<'all' | 'gold' | 'silver' | 'bronze'>('all');
  const [listingsFilter, setListingsFilter] = useState<ListingsFilter>('all');
  const [contactFilter, setContactFilter] = useState<ContactFilter>('all');
  const [sortBy, setSortBy] = useState<SortOption>('date_desc');
  const [filterOpen, setFilterOpen] = useState(false);
  const filterDropdownRef = useRef<HTMLDivElement>(null);

  // Tabs & Selection
  const [activeTab, setActiveTab] = useState<'table' | 'emails' | 'whatsapp' | 'inactivity'>('table');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [copiedType, setCopiedType] = useState<string | null>(null);

  // Autonomous Inactivity Reminders State
  const [inactivityScanning, setInactivityScanning] = useState(false);
  const [inactivityResult, setInactivityResult] = useState<any | null>(null);
  const [showInactivityEmailPreview, setShowInactivityEmailPreview] = useState(false);

  // Close filter dropdown on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (filterDropdownRef.current && !filterDropdownRef.current.contains(e.target as Node)) {
        setFilterOpen(false);
      }
    };
    if (filterOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [filterOpen]);

  const runInactivityCheck = async (force: boolean = false) => {
    setInactivityScanning(true);
    try {
      const res = await fetch('/api/cron/inactivity-reminders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ days: 30, force }),
      });
      const data = await res.json();
      setInactivityResult(data);
      if (data.success) {
        handleCopy('', `Scan Complete! Sent: ${data.emailsSent}, Skipped: ${data.emailsSkipped}`);
      } else {
        handleCopy('', `Scan Failed: ${data.error || 'Unknown error'}`);
      }
    } catch (err: any) {
      handleCopy('', `Error running scan: ${err.message}`);
    } finally {
      setInactivityScanning(false);
    }
  };

  const fetchLeads = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/campaigns');
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.leads)) {
          setLeads(data.leads);
        }
        if (data.syncStatus) {
          setSyncStatus(data.syncStatus);
        }
      }
    } catch (err) {
      console.error('Failed to load campaign leads:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleSyncContacts = async () => {
    if (syncStatus.isSynced) {
      await fetchLeads();
      handleCopy('', 'All campaign contacts are up to date.');
      return;
    }

    if (!requirePermission('campaigns.send', 'Sync Remaining Contacts')) return;
    setSyncing(true);
    try {
      const res = await fetch('/api/admin/campaigns', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'sync' }),
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.leads)) {
          setLeads(data.leads);
        }
        if (data.syncStatus) {
          setSyncStatus(data.syncStatus);
        }
        handleCopy(
          '',
          data.syncedCount > 0
            ? `Synced ${data.syncedCount} remaining contact(s)!`
            : 'All contacts are now synced.'
        );
      } else {
        handleCopy('', 'Failed to sync remaining contacts.');
      }
    } catch (err) {
      console.error('Sync failed:', err);
      handleCopy('', 'Failed to sync remaining contacts.');
    } finally {
      setSyncing(false);
    }
  };

  useEffect(() => {
    fetchLeads();
  }, []);

  // Filtered & Sorted Leads
  const filteredLeads = useMemo(() => {
    const filtered = leads.filter((l) => {
      // Tier filter
      if (tierFilter !== 'all' && l.membership_tier.toLowerCase() !== tierFilter) {
        return false;
      }

      // Listings filter
      const count = l.listings_count ?? 0;
      if (listingsFilter === 'has_listings' && count <= 0) return false;
      if (listingsFilter === 'no_listings' && count > 0) return false;

      // Contact filter
      const hasWa = Boolean(l.whatsapp && l.whatsapp.length >= 7);
      if (contactFilter === 'has_whatsapp' && !hasWa) return false;
      if (contactFilter === 'missing_whatsapp' && hasWa) return false;

      // Search query
      const q = searchQuery.toLowerCase().trim();
      if (!q) return true;
      return (
        l.email.toLowerCase().includes(q) ||
        l.whatsapp.includes(q) ||
        l.contact_name.toLowerCase().includes(q) ||
        l.company_name.toLowerCase().includes(q) ||
        l.membership_tier.toLowerCase().includes(q)
      );
    });

    return [...filtered].sort((a, b) => {
      switch (sortBy) {
        case 'date_asc':
          return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
        case 'listings_desc':
          return (b.listings_count ?? 0) - (a.listings_count ?? 0);
        case 'listings_asc':
          return (a.listings_count ?? 0) - (b.listings_count ?? 0);
        case 'company_asc':
          return a.company_name.localeCompare(b.company_name);
        case 'tier_desc':
          return (
            (TIER_WEIGHT[b.membership_tier.toLowerCase()] || 0) -
            (TIER_WEIGHT[a.membership_tier.toLowerCase()] || 0)
          );
        case 'date_desc':
        default:
          return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
      }
    });
  }, [leads, tierFilter, listingsFilter, contactFilter, searchQuery, sortBy]);

  const activeFilterCount =
    (tierFilter !== 'all' ? 1 : 0) +
    (listingsFilter !== 'all' ? 1 : 0) +
    (contactFilter !== 'all' ? 1 : 0) +
    (sortBy !== 'date_desc' ? 1 : 0);

  const resetFilters = () => {
    setTierFilter('all');
    setListingsFilter('all');
    setContactFilter('all');
    setSortBy('date_desc');
  };

  // Derived lists
  const filteredEmails = useMemo(() => {
    return filteredLeads.map((l) => l.email).filter(Boolean);
  }, [filteredLeads]);

  const filteredWhatsApp = useMemo(() => {
    return filteredLeads.map((l) => l.whatsapp).filter((w) => Boolean(w) && w.length >= 7);
  }, [filteredLeads]);

  // Multi-select helpers
  const allFilteredSelected =
    filteredLeads.length > 0 && filteredLeads.every((l) => selectedIds.has(l.id));

  const toggleSelectAll = () => {
    if (allFilteredSelected) {
      const next = new Set(selectedIds);
      filteredLeads.forEach((l) => next.delete(l.id));
      setSelectedIds(next);
    } else {
      const next = new Set(selectedIds);
      filteredLeads.forEach((l) => next.add(l.id));
      setSelectedIds(next);
    }
  };

  const toggleSelectRow = (id: string) => {
    const next = new Set(selectedIds);
    if (next.has(id)) {
      next.delete(id);
    } else {
      next.add(id);
    }
    setSelectedIds(next);
  };

  const selectedLeads = useMemo(
    () => leads.filter((l) => selectedIds.has(l.id)),
    [leads, selectedIds]
  );

  // Copy to clipboard helper
  const handleCopy = (text: string, label: string) => {
    if (text && typeof navigator !== 'undefined') {
      navigator.clipboard.writeText(text);
    }
    setCopiedType(label);
    setTimeout(() => setCopiedType(null), 2500);
  };

  // Export plain text list
  const handleExportTextList = (list: string[], filename: string) => {
    const content = list.join('\n');
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // Export selected leads
  const handleExportSelected = (mode: 'emails' | 'numbers' | 'both') => {
    if (selectedLeads.length === 0) return;

    if (mode === 'emails') {
      const emails = selectedLeads.map((l) => l.email).filter(Boolean);
      handleExportTextList(emails, `b2b_link_selected_emails_${Date.now()}.txt`);
      handleCopy('', `Exported ${emails.length} selected email(s)`);
      return;
    }

    if (mode === 'numbers') {
      const numbers = selectedLeads
        .map((l) => l.whatsapp)
        .filter((w) => Boolean(w) && w.length >= 7);
      handleExportTextList(numbers, `b2b_link_selected_numbers_${Date.now()}.txt`);
      handleCopy('', `Exported ${numbers.length} selected WhatsApp number(s)`);
      return;
    }

    const headers = [
      'Contact Name',
      'Company Name',
      'Membership Tier',
      'Email',
      'WhatsApp Number',
      'Listings Count',
      'Country',
      'Registered Date',
    ];
    const rows = selectedLeads.map((l) => [
      `"${l.contact_name.replace(/"/g, '""')}"`,
      `"${l.company_name.replace(/"/g, '""')}"`,
      `"${l.membership_tier.toUpperCase()}"`,
      `"${l.email}"`,
      `"${l.whatsapp}"`,
      `"${l.listings_count ?? 0}"`,
      `"${l.country || 'Global'}"`,
      `"${l.created_at ? l.created_at.slice(0, 10) : ''}"`,
    ]);
    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `b2b_link_selected_contacts_${Date.now()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    handleCopy('', `Exported ${selectedLeads.length} selected contact(s)`);
  };

  const goldCount = leads.filter((l) => l.membership_tier?.toLowerCase() === 'gold').length;
  const silverCount = leads.filter((l) => l.membership_tier?.toLowerCase() === 'silver').length;
  const bronzeCount = leads.filter((l) => l.membership_tier?.toLowerCase() === 'bronze').length;

  return (
    <div className="w-full space-y-6 px-2 sm:px-4 lg:px-6">
      {/* Toast Notification */}
      {copiedType && (
        <div className="fixed bottom-6 right-6 z-50 bg-[#0B1528] text-white px-5 py-3.5 rounded-2xl shadow-2xl border border-slate-700 flex items-center gap-3 animate-in fade-in slide-in-from-bottom-2 duration-200">
          <div className="w-7 h-7 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center">
            <Check className="w-4 h-4" />
          </div>
          <span className="text-sm font-semibold">{copiedType}</span>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-1">
        <div>
          <div className="flex flex-wrap items-center gap-2.5 mb-2.5">
            <span className="bg-amber-100 text-amber-900 border border-amber-300 text-xs font-extrabold uppercase tracking-wide px-3.5 py-1 rounded-full inline-flex items-center gap-1.5 shadow-2xs">
              <ShieldCheck className="w-3.5 h-3.5 text-amber-700" />
              Admin Exclusive
            </span>
            {syncStatus.isSynced ? (
              <span className="bg-emerald-50 text-emerald-800 border border-emerald-200 text-xs font-bold px-3.5 py-1 rounded-full inline-flex items-center gap-2 shadow-2xs">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                Auto-Synced on Registration
              </span>
            ) : (
              <span className="bg-amber-50 text-amber-800 border border-amber-200 text-xs font-bold px-3.5 py-1 rounded-full inline-flex items-center gap-2 shadow-2xs">
                <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
                {syncStatus.pendingCount} Contact(s) Pending Sync
              </span>
            )}
          </div>
          <h1 className="text-3xl sm:text-[34px] font-extrabold text-[#0B1F3A] tracking-tight">
            Campaign Leads &amp; Outreach Lists
          </h1>
          <p className="text-base text-[#5B6B82] mt-1.5 font-normal">
            Direct database of verified emails and WhatsApp phone numbers captured when accounts are created, reserved for admin marketing campaigns.
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={handleSyncContacts}
            disabled={loading || syncing}
            className={`text-sm font-bold px-5 py-2.5 rounded-full border transition cursor-pointer flex items-center gap-2 shadow-xs disabled:opacity-60 ${
              syncStatus.isSynced
                ? 'bg-emerald-50 border-emerald-200 hover:bg-emerald-100 text-emerald-800'
                : 'bg-amber-50 border-amber-300 hover:bg-amber-100 text-amber-900'
            }`}
            title={
              syncStatus.isSynced
                ? 'All contacts are synced'
                : `Sync ${syncStatus.pendingCount} remaining contact(s)`
            }
          >
            {syncStatus.isSynced ? (
              <>
                <CheckCircle2 className={`w-4 h-4 text-emerald-600 ${loading ? 'animate-pulse' : ''}`} />
                <span>Synced</span>
              </>
            ) : (
              <>
                <RefreshCw className={`w-4 h-4 text-amber-600 ${syncing || loading ? 'animate-spin' : ''}`} />
                <span>{syncing ? 'Syncing...' : `Sync (${syncStatus.pendingCount})`}</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Metric Cards Row (3 Cards Only) */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        {/* Card 1: Total Leads */}
        <div className="bg-white rounded-2xl p-5 border border-[#EAEFF6] shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between text-slate-400 mb-2.5">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Total Campaign Contacts
              </span>
              <Users className="w-5 h-5 text-[#0A6CFF]" />
            </div>
            <div className="text-3xl font-black text-[#0B1F3A] leading-tight">
              {leads.length}
            </div>
          </div>
          <div className="text-sm text-slate-600 mt-3 font-medium flex flex-wrap items-center gap-x-2 gap-y-1">
            <span><strong className="text-amber-700 font-bold">{goldCount}</strong> Gold</span>
            <span className="text-slate-300">&bull;</span>
            <span><strong className="text-slate-700 font-bold">{silverCount}</strong> Silver</span>
            <span className="text-slate-300">&bull;</span>
            <span><strong className="text-orange-700 font-bold">{bronzeCount}</strong> Bronze</span>
          </div>
        </div>

        {/* Card 2: Email List */}
        <div className="bg-white rounded-2xl p-5 border border-[#EAEFF6] shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between text-slate-400 mb-2.5">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Email Outreach List
              </span>
              <Mail className="w-5 h-5 text-blue-500" />
            </div>
            <div className="text-3xl font-black text-[#0A6CFF] leading-tight">
              {filteredEmails.length}
            </div>
            <div className="text-sm text-slate-500 mt-1">
              Active corporate inboxes
            </div>
          </div>
          <button
            type="button"
            onClick={() => handleCopy(filteredEmails.join(', '), `Copied ${filteredEmails.length} emails to clipboard!`)}
            className="mt-4 w-full bg-[#EBF3FF] hover:bg-[#DCE9FF] text-[#0A6CFF] text-sm font-bold py-2.5 rounded-xl transition flex items-center justify-center gap-2 cursor-pointer"
          >
            <Copy className="w-4 h-4" />
            <span>Copy All Emails</span>
          </button>
        </div>

        {/* Card 3: WhatsApp List */}
        <div className="bg-white rounded-2xl p-5 border border-[#EAEFF6] shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between text-slate-400 mb-2.5">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                WhatsApp Broadcast List
              </span>
              <Phone className="w-5 h-5 text-emerald-600" />
            </div>
            <div className="text-3xl font-black text-emerald-600 leading-tight">
              {filteredWhatsApp.length}
            </div>
            <div className="text-sm text-slate-500 mt-1">
              International formatted numbers
            </div>
          </div>
          <button
            type="button"
            onClick={() => handleCopy(filteredWhatsApp.join(', '), `Copied ${filteredWhatsApp.length} WhatsApp numbers!`)}
            className="mt-4 w-full bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-sm font-bold py-2.5 rounded-xl transition flex items-center justify-center gap-2 cursor-pointer"
          >
            <Copy className="w-4 h-4" />
            <span>Copy All WhatsApp</span>
          </button>
        </div>
      </div>

      {/* Connected Tabs + Content Shell */}
      <div className="w-full">
        {/* Full-Width View Tabs Directly Connected Above Panel */}
        <div className="w-full bg-[#F1F5F9] border border-[#EAEFF6] border-b-0 rounded-t-2xl p-1.5 grid grid-cols-2 lg:grid-cols-4 gap-1.5">
          <button
            type="button"
            onClick={() => setActiveTab('table')}
            className={`text-sm font-bold px-4 py-2.5 rounded-xl transition cursor-pointer flex items-center justify-center gap-2 whitespace-nowrap ${
              activeTab === 'table'
                ? 'bg-white text-[#0B1F3A] shadow-xs'
                : 'text-slate-600 hover:text-slate-900 hover:bg-white/50'
            }`}
          >
            <Users className="w-4 h-4 text-[#0A6CFF] shrink-0" />
            <span>Lead Directory ({filteredLeads.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('emails')}
            className={`text-sm font-bold px-4 py-2.5 rounded-xl transition cursor-pointer flex items-center justify-center gap-2 whitespace-nowrap ${
              activeTab === 'emails'
                ? 'bg-white text-[#0B1F3A] shadow-xs'
                : 'text-slate-600 hover:text-slate-900 hover:bg-white/50'
            }`}
          >
            <Mail className="w-4 h-4 text-blue-600 shrink-0" />
            <span>Email Blast View</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('whatsapp')}
            className={`text-sm font-bold px-4 py-2.5 rounded-xl transition cursor-pointer flex items-center justify-center gap-2 whitespace-nowrap ${
              activeTab === 'whatsapp'
                ? 'bg-white text-[#0B1F3A] shadow-xs'
                : 'text-slate-600 hover:text-slate-900 hover:bg-white/50'
            }`}
          >
            <Phone className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>WhatsApp Numbers View</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('inactivity')}
            className={`text-sm font-bold px-4 py-2.5 rounded-xl transition cursor-pointer flex items-center justify-center gap-2 whitespace-nowrap ${
              activeTab === 'inactivity'
                ? 'bg-[#0B1F3A] text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900 hover:bg-white/50'
            }`}
          >
            <Clock className="w-4 h-4 text-amber-400 shrink-0" />
            <span>Inactivity Reminders</span>
            <span className="bg-amber-500/20 text-amber-500 text-[11px] px-2 py-0.5 rounded font-extrabold uppercase">
              Auto
            </span>
          </button>
        </div>

        {/* TAB 1: ALL LEADS TABLE */}
        {activeTab === 'table' && (
          <div className="bg-white rounded-b-2xl border border-[#EAEFF6] shadow-xs">
            {/* Search & Inline Filter Dropdown Toolbar */}
            <div className="p-4 sm:p-5 border-b border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="flex flex-wrap sm:flex-nowrap items-center gap-3 flex-1">
                {/* Search bar */}
                <div className="relative flex-1 min-w-[240px] max-w-md">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search name, company, email, phone, or tier..."
                    className="w-full pl-10 pr-4 py-2.5 text-sm bg-[#F8FAFC] border border-slate-200 rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#0A6CFF] font-medium transition"
                  />
                </div>

                {/* Inline Filter & Sort Dropdown */}
                <div className="relative" ref={filterDropdownRef}>
                  <button
                    type="button"
                    onClick={() => setFilterOpen((prev) => !prev)}
                    className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm font-bold rounded-xl border transition cursor-pointer whitespace-nowrap ${
                      filterOpen || activeFilterCount > 0
                        ? 'bg-[#EBF3FF] border-[#0A6CFF]/40 text-[#0A6CFF]'
                        : 'bg-[#F8FAFC] border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <SlidersHorizontal className="w-4 h-4" />
                    <span>Filter &amp; Sort</span>
                    {activeFilterCount > 0 && (
                      <span className="bg-[#0A6CFF] text-white text-xs font-extrabold px-1.5 py-0.2 rounded-full">
                        {activeFilterCount}
                      </span>
                    )}
                    <ChevronDown className={`w-4 h-4 transition-transform ${filterOpen ? 'rotate-180' : ''}`} />
                  </button>

                  {filterOpen && (
                    <div className="absolute left-0 sm:left-auto sm:right-0 lg:left-0 mt-2 w-80 sm:w-96 bg-white border border-[#EAEFF6] rounded-2xl shadow-2xl p-5 z-30 space-y-4">
                      <div className="flex items-center justify-between pb-2.5 border-b border-slate-100">
                        <span className="text-sm font-extrabold text-[#0B1F3A]">
                          Filter &amp; Sort Leads
                        </span>
                        <button
                          type="button"
                          onClick={resetFilters}
                          className="text-xs font-bold text-[#0A6CFF] hover:underline inline-flex items-center gap-1 cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          Reset
                        </button>
                      </div>

                      {/* Account Tier */}
                      <div>
                        <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                          Account Tier
                        </label>
                        <div className="grid grid-cols-4 gap-1.5">
                          {(['all', 'gold', 'silver', 'bronze'] as const).map((tier) => (
                            <button
                              key={tier}
                              type="button"
                              onClick={() => setTierFilter(tier)}
                              className={`py-2 px-2 rounded-xl text-xs font-bold capitalize border transition cursor-pointer ${
                                tierFilter === tier
                                  ? 'bg-[#0B1F3A] text-white border-[#0B1F3A]'
                                  : 'bg-[#F8FAFC] text-slate-700 border-slate-200 hover:bg-slate-100'
                              }`}
                            >
                              {tier === 'all' ? 'All' : tier}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Listings Activity */}
                      <div>
                        <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                          Listings Posted
                        </label>
                        <div className="grid grid-cols-3 gap-1.5">
                          {[
                            { value: 'all', label: 'All' },
                            { value: 'has_listings', label: 'Has Listings' },
                            { value: 'no_listings', label: '0 Listings' },
                          ].map((opt) => (
                            <button
                              key={opt.value}
                              type="button"
                              onClick={() => setListingsFilter(opt.value as ListingsFilter)}
                              className={`py-2 px-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
                                listingsFilter === opt.value
                                  ? 'bg-[#0B1F3A] text-white border-[#0B1F3A]'
                                  : 'bg-[#F8FAFC] text-slate-700 border-slate-200 hover:bg-slate-100'
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* WhatsApp Availability */}
                      <div>
                        <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                          WhatsApp Number
                        </label>
                        <div className="grid grid-cols-3 gap-1.5">
                          {[
                            { value: 'all', label: 'All' },
                            { value: 'has_whatsapp', label: 'Has Number' },
                            { value: 'missing_whatsapp', label: 'Missing' },
                          ].map((opt) => (
                            <button
                              key={opt.value}
                              type="button"
                              onClick={() => setContactFilter(opt.value as ContactFilter)}
                              className={`py-2 px-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
                                contactFilter === opt.value
                                  ? 'bg-[#0B1F3A] text-white border-[#0B1F3A]'
                                  : 'bg-[#F8FAFC] text-slate-700 border-slate-200 hover:bg-slate-100'
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Sort By */}
                      <div>
                        <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                          Sort Order
                        </label>
                        <select
                          value={sortBy}
                          onChange={(e) => setSortBy(e.target.value as SortOption)}
                          className="w-full bg-[#F8FAFC] border border-slate-200 text-slate-800 text-sm font-semibold px-3 py-2.5 rounded-xl focus:outline-none focus:border-[#0A6CFF] cursor-pointer"
                        >
                          <option value="date_desc">Date Registered (Newest First)</option>
                          <option value="date_asc">Date Registered (Oldest First)</option>
                          <option value="listings_desc">Listings Count (High to Low)</option>
                          <option value="listings_asc">Listings Count (Low to High)</option>
                          <option value="tier_desc">Account Tier (Gold &rarr; Bronze)</option>
                          <option value="company_asc">Company Name (A &ndash; Z)</option>
                        </select>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Multi-Select Export Bar */}
              {selectedLeads.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 bg-[#EBF3FF] border border-[#BFDBFE] px-3.5 py-2 rounded-xl">
                  <span className="text-sm font-extrabold text-[#0B1F3A] mr-1">
                    {selectedLeads.length} selected
                  </span>
                  <button
                    type="button"
                    onClick={() => handleExportSelected('emails')}
                    className="bg-white hover:bg-slate-50 text-[#0A6CFF] border border-blue-200 text-xs font-bold px-3 py-1.5 rounded-lg transition inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Mail className="w-3.5 h-3.5" />
                    <span>Export Emails</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExportSelected('numbers')}
                    className="bg-white hover:bg-slate-50 text-emerald-700 border border-emerald-200 text-xs font-bold px-3 py-1.5 rounded-lg transition inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Phone className="w-3.5 h-3.5" />
                    <span>Export Numbers</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExportSelected('both')}
                    className="bg-[#0A6CFF] hover:bg-[#0857CF] text-white text-xs font-bold px-3 py-1.5 rounded-lg transition inline-flex items-center gap-1.5 cursor-pointer shadow-2xs"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export Both (CSV)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedIds(new Set())}
                    className="p-1.5 text-slate-500 hover:text-slate-800 rounded-lg transition cursor-pointer"
                    title="Clear selection"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#F8FAFC] border-b border-slate-200/80 text-xs font-bold uppercase tracking-wider text-slate-500">
                    <th className="py-3.5 pl-5 pr-2 w-10">
                      <input
                        type="checkbox"
                        checked={allFilteredSelected}
                        onChange={toggleSelectAll}
                        aria-label="Select all visible leads"
                        className="w-4 h-4 rounded border-slate-300 text-[#0A6CFF] focus:ring-[#0A6CFF] cursor-pointer"
                      />
                    </th>
                    <th className="py-3.5 px-4">Contact / Enterprise</th>
                    <th className="py-3.5 px-4">Account Tier</th>
                    <th className="py-3.5 px-4">Corporate Email</th>
                    <th className="py-3.5 px-4">WhatsApp Number</th>
                    <th className="py-3.5 px-4">Listings</th>
                    <th className="py-3.5 px-4">Country</th>
                    <th className="py-3.5 px-4">Registered Date</th>
                    <th className="py-3.5 px-5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {filteredLeads.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-14 text-center text-base text-slate-400">
                        No campaign leads matching your filter.
                      </td>
                    </tr>
                  ) : (
                    filteredLeads.map((lead) => {
                      const cleanPhone = lead.whatsapp.replace(/[^\d]/g, '');
                      const isSelected = selectedIds.has(lead.id);

                      return (
                        <tr
                          key={lead.id}
                          className={`transition ${
                            isSelected ? 'bg-blue-50/50' : 'hover:bg-slate-50/70'
                          }`}
                        >
                          {/* Checkbox */}
                          <td className="py-4 pl-5 pr-2">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => toggleSelectRow(lead.id)}
                              aria-label={`Select ${lead.contact_name}`}
                              className="w-4 h-4 rounded border-slate-300 text-[#0A6CFF] focus:ring-[#0A6CFF] cursor-pointer"
                            />
                          </td>

                          {/* Name & Company */}
                          <td className="py-4 px-4">
                            <div className="text-[15px] font-bold text-[#0B1F3A] leading-snug">
                              {lead.contact_name}
                            </div>
                            <div className="text-[13px] text-[#5B6B82] font-medium mt-0.5">
                              {lead.company_name}
                            </div>
                          </td>

                          {/* Tier Badge Only */}
                          <td className="py-4 px-4">
                            <span
                              className={`text-xs font-extrabold uppercase px-3 py-1 rounded-full inline-block ${getTierBadgeClasses(
                                lead.membership_tier
                              )}`}
                            >
                              {lead.membership_tier}
                            </span>
                          </td>

                          {/* Email */}
                          <td className="py-4 px-4">
                            <div className="flex items-center gap-2">
                              <a
                                href={`mailto:${lead.email}`}
                                className="text-sm font-medium text-[#0A6CFF] hover:underline truncate max-w-[230px]"
                              >
                                {lead.email}
                              </a>
                              <button
                                type="button"
                                onClick={() => handleCopy(lead.email, `Copied email: ${lead.email}`)}
                                className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition cursor-pointer"
                                title="Copy email"
                              >
                                <Copy className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>

                          {/* WhatsApp */}
                          <td className="py-4 px-4">
                            {lead.whatsapp ? (
                              <div className="flex items-center gap-1.5">
                                <span className="font-mono text-sm text-slate-800 font-semibold">
                                  {lead.whatsapp}
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleCopy(lead.whatsapp, `Copied WhatsApp: ${lead.whatsapp}`)
                                  }
                                  className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition cursor-pointer"
                                  title="Copy number"
                                >
                                  <Copy className="w-3.5 h-3.5" />
                                </button>
                                <a
                                  href={`https://wa.me/${cleanPhone}`}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="p-1.5 text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50 rounded-lg transition"
                                  title="Open WhatsApp"
                                >
                                  <ExternalLink className="w-3.5 h-3.5" />
                                </a>
                              </div>
                            ) : (
                              <span className="text-sm text-slate-400 italic">Not provided</span>
                            )}
                          </td>

                          {/* Listings Count */}
                          <td className="py-4 px-4 text-sm font-semibold text-slate-700">
                            {lead.listings_count ?? 0}
                          </td>

                          {/* Country */}
                          <td className="py-4 px-4 text-sm text-slate-600 font-medium">
                            {lead.country || 'Global'}
                          </td>

                          {/* Date */}
                          <td className="py-4 px-4 text-sm text-slate-500" suppressHydrationWarning>
                            {lead.created_at ? lead.created_at.slice(0, 10) : ''}
                          </td>

                          {/* Direct Actions (Icons Only) */}
                          <td className="py-4 px-5 text-right">
                            <div className="inline-flex items-center gap-2">
                              <a
                                href={`mailto:${lead.email}?subject=B2B%20LINK%20Wholesale%20Campaign`}
                                title={`Email ${lead.contact_name}`}
                                aria-label={`Email ${lead.contact_name}`}
                                className="w-9 h-9 rounded-full bg-white border border-slate-200 hover:bg-blue-50 hover:border-blue-300 text-slate-700 hover:text-[#0A6CFF] transition inline-flex items-center justify-center"
                              >
                                <Mail className="w-4 h-4" />
                              </a>
                              {lead.whatsapp && (
                                <a
                                  href={`https://wa.me/${cleanPhone}?text=Hello%20${encodeURIComponent(
                                    lead.contact_name
                                  )},%20this%20is%20Jeff%20from%20B2B%20LINK.`}
                                  target="_blank"
                                  rel="noreferrer"
                                  title={`WhatsApp ${lead.contact_name}`}
                                  aria-label={`WhatsApp ${lead.contact_name}`}
                                  className="w-9 h-9 rounded-full bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 transition inline-flex items-center justify-center"
                                >
                                  <MessageSquare className="w-4 h-4" />
                                </a>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 2: QUICK EMAIL BLAST VIEW */}
        {activeTab === 'emails' && (
          <div className="bg-white rounded-b-2xl border border-[#EAEFF6] p-6 space-y-5 shadow-xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
              <div>
                <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                  <Mail className="w-5 h-5 text-blue-600" />
                  <span>Email Blast List ({filteredEmails.length} active addresses)</span>
                </h3>
                <p className="text-sm text-slate-500 mt-1">
                  Comma-separated string ready to copy-paste into BCC fields, Mailchimp, SendGrid, or Resend audiences.
                </p>
              </div>
              <div className="flex items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={() => handleCopy(filteredEmails.join(', '), `Copied ${filteredEmails.length} emails to clipboard!`)}
                  className="bg-[#0A6CFF] hover:bg-[#0857CF] text-white text-sm font-bold px-5 py-2.5 rounded-full transition flex items-center gap-2 cursor-pointer shadow-xs"
                >
                  <Copy className="w-4 h-4" />
                  <span>Copy All ({filteredEmails.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleExportTextList(filteredEmails, `b2b_link_emails_${tierFilter}.txt`)}
                  className="bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-sm font-bold px-4 py-2.5 rounded-full transition flex items-center gap-2 cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>Download .txt</span>
                </button>
              </div>
            </div>

            <textarea
              readOnly
              rows={8}
              value={filteredEmails.join(', ')}
              className="w-full p-4 bg-slate-50 border border-slate-200 rounded-xl text-sm font-mono text-slate-800 focus:outline-none resize-none leading-relaxed"
            />

            <div className="p-4 bg-blue-50/70 border border-blue-200 rounded-xl text-sm text-blue-900 flex items-start gap-3">
              <ShieldCheck className="w-5 h-5 text-blue-600 shrink-0 mt-0.5" />
              <div>
                <strong className="font-bold">Campaign Delivery Notice:</strong> All registered business emails are pre-filtered for valid commercial corporate domains. For cold broadcast compliance, use the platform&apos;s official transactional sender in <code className="font-mono bg-blue-100 px-1.5 py-0.5 rounded">lib/email/dispatcher.ts</code>.
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: QUICK WHATSAPP NUMBERS VIEW */}
        {activeTab === 'whatsapp' && (
          <div className="bg-white rounded-b-2xl border border-[#EAEFF6] p-6 space-y-5 shadow-xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
              <div>
                <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                  <Phone className="w-5 h-5 text-emerald-600" />
                  <span>WhatsApp Broadcast Numbers ({filteredWhatsApp.length} active numbers)</span>
                </h3>
                <p className="text-sm text-slate-500 mt-1">
                  Formatted in international E.164 standard (+CountryCode) ready for bulk WhatsApp broadcast tools, CRM import, or Meta Business Cloud API.
                </p>
              </div>
              <div className="flex items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={() => handleCopy(filteredWhatsApp.join(', '), `Copied ${filteredWhatsApp.length} WhatsApp numbers!`)}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold px-5 py-2.5 rounded-full transition flex items-center gap-2 cursor-pointer shadow-xs"
                >
                  <Copy className="w-4 h-4" />
                  <span>Copy All ({filteredWhatsApp.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleExportTextList(filteredWhatsApp, `b2b_link_whatsapp_${tierFilter}.txt`)}
                  className="bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-sm font-bold px-4 py-2.5 rounded-full transition flex items-center gap-2 cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>Download .txt</span>
                </button>
              </div>
            </div>

            <textarea
              readOnly
              rows={8}
              value={filteredWhatsApp.join('\n')}
              className="w-full p-4 bg-slate-50 border border-slate-200 rounded-xl text-sm font-mono text-slate-800 focus:outline-none resize-none leading-relaxed"
            />

            <div className="p-4 bg-emerald-50/70 border border-emerald-200 rounded-xl text-sm text-emerald-950 flex items-start gap-3">
              <Share2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
              <div>
                <strong className="font-bold">WhatsApp Campaign Readiness:</strong> Numbers are automatically formatted with national dial codes (+44, +46, +33, +49, +31, +92) captured during the account onboarding flow.
              </div>
            </div>
          </div>
        )}

        {/* TAB 4: AUTONOMOUS INACTIVITY REMINDERS */}
        {activeTab === 'inactivity' && (
          <div className="space-y-6">
            {/* Main Control Card */}
            <div className="bg-white rounded-b-2xl border border-[#EAEFF6] p-6 shadow-xs">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-slate-100">
                <div>
                  <div className="flex items-center gap-2 mb-2">
                    <span className="bg-amber-100 text-amber-900 border border-amber-200 text-xs font-black uppercase px-2.5 py-0.5 rounded-full flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-amber-600" />
                      Autonomous Background Job
                    </span>
                    <span className="bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-bold px-2.5 py-0.5 rounded-full flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                      Cron Endpoint Active
                    </span>
                  </div>
                  <h3 className="text-2xl font-extrabold text-[#0B1F3A] tracking-tight">
                    30-Day Inactivity Reminder Engine
                  </h3>
                  <p className="text-sm text-[#5B6B82] mt-1.5 max-w-2xl leading-relaxed">
                    Automatically scans wholesale accounts that have had no login activity for over 30 days (1 month). Dispatches a personalized email urging members to log in and refresh their Want-To-Buy (WTB) and Want-To-Sell (WTS) requests, and posts a notification in their in-app desk.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setShowInactivityEmailPreview(true)}
                    className="bg-white border border-[#E2E8F0] hover:bg-slate-50 text-[#0F172A] text-sm font-bold px-4 py-2.5 rounded-full transition cursor-pointer flex items-center gap-2 shadow-2xs"
                  >
                    <Eye className="w-4 h-4 text-blue-600" />
                    <span>Preview Email</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => runInactivityCheck(false)}
                    disabled={inactivityScanning}
                    className="bg-[#0A6CFF] hover:bg-[#0857CF] text-white text-sm font-bold px-5 py-2.5 rounded-full transition flex items-center gap-2 cursor-pointer shadow-xs disabled:opacity-60"
                  >
                    <RefreshCw className={`w-4 h-4 ${inactivityScanning ? 'animate-spin' : ''}`} />
                    <span>{inactivityScanning ? 'Scanning...' : 'Run Inactivity Check Now'}</span>
                  </button>
                </div>
              </div>

              {/* Config Specs Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mt-5">
                <div className="bg-[#F8FAFC] border border-slate-200/80 rounded-xl p-4">
                  <div className="text-xs font-bold uppercase text-slate-500">Autonomous Schedule</div>
                  <div className="text-base font-black text-[#0B1F3A] mt-1">Daily at 08:00 UTC</div>
                  <div className="text-xs text-slate-500 font-mono mt-0.5">vercel.json &bull; cron</div>
                </div>

                <div className="bg-[#F8FAFC] border border-slate-200/80 rounded-xl p-4">
                  <div className="text-xs font-bold uppercase text-slate-500">Inactivity Trigger</div>
                  <div className="text-base font-black text-[#0B1F3A] mt-1">30 Days (1 Month)</div>
                  <div className="text-xs text-slate-500 mt-0.5">Based on last active date</div>
                </div>

                <div className="bg-[#F8FAFC] border border-slate-200/80 rounded-xl p-4">
                  <div className="text-xs font-bold uppercase text-slate-500">Cooldown Protection</div>
                  <div className="text-base font-black text-[#0B1F3A] mt-1">30-Day Cooldown</div>
                  <div className="text-xs text-slate-500 mt-0.5">Zero spam guarantee</div>
                </div>

                <div className="bg-[#F8FAFC] border border-slate-200/80 rounded-xl p-4">
                  <div className="text-xs font-bold uppercase text-slate-500">Channels Dispatched</div>
                  <div className="text-base font-black text-[#0B1F3A] mt-1">Email + In-App Desk</div>
                  <div className="text-xs text-slate-500 mt-0.5">support@b2blink.eu</div>
                </div>
              </div>

              {/* Webhook & Cron Integration Note */}
              <div className="mt-5 p-4 bg-blue-50/60 border border-blue-200 rounded-xl text-sm text-blue-900 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <ShieldCheck className="w-5 h-5 text-blue-600 shrink-0" />
                  <span>
                    <strong>Autonomous Cron Endpoint:</strong>{' '}
                    <code className="font-mono bg-blue-100/80 text-blue-800 px-2 py-0.5 rounded text-xs">
                      /api/cron/inactivity-reminders
                    </code>
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (!requirePermission('campaigns.send', 'Dispatch Inactivity Reminder Emails')) return;
                    runInactivityCheck(true);
                  }}
                  disabled={inactivityScanning}
                  className="text-xs text-blue-700 hover:text-blue-900 font-bold underline cursor-pointer"
                >
                  Force Run (Bypass 30d Cooldown)
                </button>
              </div>
            </div>

            {/* Results Summary Box if scan was triggered */}
            {inactivityResult && (
              <div className="bg-white rounded-2xl border border-[#EAEFF6] p-6 shadow-xs animate-in fade-in duration-200">
                <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                  <h4 className="text-base font-extrabold text-[#0B1F3A] flex items-center gap-2">
                    <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                    <span suppressHydrationWarning>
                      Latest Scan Execution Results ({new Date(inactivityResult.timestamp).toLocaleTimeString()})
                    </span>
                  </h4>
                  <div className="flex items-center gap-2 text-xs">
                    <span className="bg-emerald-100 text-emerald-800 font-bold px-2.5 py-1 rounded-full">
                      {inactivityResult.emailsSent} Sent
                    </span>
                    <span className="bg-slate-100 text-slate-700 font-bold px-2.5 py-1 rounded-full">
                      {inactivityResult.emailsSkipped} Skipped (Recent)
                    </span>
                    {inactivityResult.emailsFailed > 0 && (
                      <span className="bg-red-100 text-red-800 font-bold px-2.5 py-1 rounded-full">
                        {inactivityResult.emailsFailed} Failed
                      </span>
                    )}
                  </div>
                </div>

                {/* Details table */}
                <div className="mt-4 overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500 font-bold uppercase text-xs">
                        <th className="py-3 px-3">Company / Contact</th>
                        <th className="py-3 px-3">Email</th>
                        <th className="py-3 px-3">Days Inactive</th>
                        <th className="py-3 px-3">WTB / WTS Lots</th>
                        <th className="py-3 px-3">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {inactivityResult.details?.map((d: any, idx: number) => (
                        <tr key={idx} className="hover:bg-slate-50">
                          <td className="py-3 px-3 font-bold text-slate-900">
                            {d.companyName}
                            <span className="block text-xs font-normal text-slate-500">{d.contactName}</span>
                          </td>
                          <td className="py-3 px-3 font-mono text-slate-700">{d.email}</td>
                          <td className="py-3 px-3">
                            <span className={`font-bold ${d.daysInactive >= 30 ? 'text-amber-600' : 'text-slate-600'}`}>
                              {d.daysInactive} days
                            </span>
                          </td>
                          <td className="py-3 px-3">
                            <span className="text-blue-600 font-bold">{d.activeWtbCount} WTB</span> &middot;{' '}
                            <span className="text-emerald-600 font-bold">{d.activeWtsCount} WTS</span>
                          </td>
                          <td className="py-3 px-3">
                            {d.status === 'sent' && (
                              <span className="bg-emerald-100 text-emerald-800 font-bold px-2.5 py-0.5 rounded-full text-xs">
                                Email Dispatched
                              </span>
                            )}
                            {d.status === 'skipped_recent_notification' && (
                              <span className="bg-slate-100 text-slate-600 font-medium px-2.5 py-0.5 rounded-full text-xs">
                                Cooldown Skipped
                              </span>
                            )}
                            {d.status === 'not_inactive' && (
                              <span className="bg-blue-50 text-blue-700 font-medium px-2.5 py-0.5 rounded-full text-xs">
                                Active (&lt;30d)
                              </span>
                            )}
                            {d.status === 'failed' && (
                              <span className="bg-red-100 text-red-700 font-bold px-2.5 py-0.5 rounded-full text-xs">
                                Failed: {d.error || 'Error'}
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* MODAL: INACTIVITY EMAIL PREVIEW */}
      {showInactivityEmailPreview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0B1528]/80 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl max-w-xl w-full max-h-[90vh] overflow-y-auto shadow-2xl border border-slate-200">
            {/* Modal Header */}
            <div className="p-5 border-b border-slate-100 flex items-center justify-between sticky top-0 bg-white/95 backdrop-blur-xs z-10">
              <div className="flex items-center gap-2">
                <span className="bg-blue-50 text-[#0A6CFF] text-[10px] font-black uppercase px-2.5 py-1 rounded-full border border-blue-200">
                  Email Preview
                </span>
                <h3 className="font-extrabold text-[#0B1F3A] text-sm">
                  Monthly Inactivity Reminder (WTB &amp; WTS Refresh)
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowInactivityEmailPreview(false)}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-full transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Email Canvas Preview */}
            <div className="p-6 bg-[#F3F6FB]">
              <div className="bg-white rounded-2xl border border-[#EAEFF6] p-6 shadow-xs space-y-4">
                {/* Header branding */}
                <div className="flex items-center justify-between pb-4 border-b border-slate-100">
                  <div className="font-black text-[#0B1F3A] text-lg">
                    B2B <span className="text-[#00C2FF]">LINK</span>
                  </div>
                  <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200">
                    Account Reminder
                  </span>
                </div>

                {/* Email Body */}
                <h2 className="text-xl font-extrabold text-[#0B1F3A] tracking-tight">
                  Keep Your Trading Requirements Fresh
                </h2>

                <p className="text-xs text-slate-700 leading-relaxed">
                  Hello <strong>Acme Electronics Representative</strong>,
                </p>

                <p className="text-xs text-slate-700 leading-relaxed">
                  It has been <strong>35 days (over 1 month)</strong> since your last activity on the <strong>B2B LINK</strong> wholesale network.
                </p>

                <p className="text-xs text-slate-700 leading-relaxed">
                  Wholesale pricing, buyer demand, and stock availability across consumer technology move rapidly. To ensure your company continues to receive verified Buyer-Seller Matches, competitive quotations, and relevant trade inquiries, we recommend logging in to review and refresh your active listings:
                </p>

                {/* WTB & WTS Boxes */}
                <div className="bg-[#F8FAFC] border border-slate-200 rounded-xl p-4 space-y-3">
                  <div className="pb-3 border-b border-slate-200">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="bg-[#0A6CFF] text-white text-[10px] font-black px-1.5 py-0.5 rounded uppercase">
                        WTB Sourcing
                      </span>
                      <strong className="text-xs text-[#0B1F3A]">Want-To-Buy Procurement Demands</strong>
                    </div>
                    <p className="text-[11px] text-slate-600 leading-normal">
                      You currently have <strong className="text-blue-600">3</strong> active procurement request(s). Refresh target purchase quantities and target prices, or mark fulfilled requests as closed to prevent outdated quotations.
                    </p>
                  </div>

                  <div>
                    <div className="flex items-center gap-2 mb-1">
                      <span className="bg-[#00C2FF] text-[#0B1F3A] text-[10px] font-black px-1.5 py-0.5 rounded uppercase">
                        WTS Inventory
                      </span>
                      <strong className="text-xs text-[#0B1F3A]">Want-To-Sell Available Lots</strong>
                    </div>
                    <p className="text-[11px] text-slate-600 leading-normal">
                      You currently have <strong className="text-cyan-700">8</strong> active stock listing(s). Update available quantities, condition grades, and asking prices to ensure high visibility to active European buyers.
                    </p>
                  </div>
                </div>

                <div className="bg-[#EFF6FF] border border-[#BFDBFE] rounded-xl p-3 text-[11px] text-blue-900 leading-normal">
                  💡 <strong>Unified Wholesale Account:</strong> All B2B LINK accounts can both source demand and liquidate excess inventory with <strong>0% transaction commission</strong>.
                </div>

                <div className="pt-2 text-center">
                  <span className="inline-block bg-[#0A6CFF] text-white text-xs font-bold px-6 py-2.5 rounded-full shadow-xs">
                    Log In &amp; Update Listings
                  </span>
                </div>

                <div className="pt-4 border-t border-slate-100 text-xs text-slate-600">
                  Kind regards,<br />
                  <strong className="text-[#0B1F3A]">B2B LINK Trading Support</strong><br />
                  <span className="text-[11px] text-slate-400">Trading Board Desk &bull; support@b2blink.eu</span>
                </div>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="p-4 bg-slate-50 border-t border-slate-100 flex items-center justify-between">
              <span className="text-xs text-slate-500">Sender: notifications@b2blink.eu</span>
              <button
                type="button"
                onClick={() => setShowInactivityEmailPreview(false)}
                className="bg-[#0B1F3A] hover:bg-[#081528] text-white text-xs font-bold px-4 py-2 rounded-full transition cursor-pointer"
              >
                Close Preview
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
