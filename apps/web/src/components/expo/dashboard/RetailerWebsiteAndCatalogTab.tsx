'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { Globe, ShoppingBag, Image as ImageIcon, Tag, Save, Plus, Trash2, Pencil, X, Upload, ExternalLink, Lock, Megaphone } from 'lucide-react';
import { Button } from '@/components/ui/button';

export function RetailerWebsiteAndCatalogTab({
  section,
  listing,
  entitlementState,
  onReload,
}: {
  section: string;
  listing: any;
  entitlementState: any;
  onReload: () => void;
}) {
  const canEdit = Boolean(entitlementState?.canEditMicrosite || !entitlementState?.hasAssignment);
  const entitlements = entitlementState?.entitlements || {};

  const [siteForm, setSiteForm] = useState({
    brandName: listing?.brandName || '',
    category: listing?.category || 'general',
    shortDescription: listing?.shortDescription || '',
    fullDescription: listing?.fullDescription || '',
    contactNumber: listing?.contactNumber || '',
    whatsappNumber: listing?.whatsappNumber || '',
    email: listing?.email || '',
    websiteUrl: listing?.websiteUrl || '',
    address: listing?.address || '',
    city: listing?.city || '',
    state: listing?.state || '',
    googleMapsUrl: listing?.googleMapsUrl || '',
    logoUrl: listing?.logoUrl || '',
    coverUrl: listing?.coverUrl || '',
    bannerUrl: listing?.bannerUrl || '',
    primaryColor: listing?.primaryColor || '#0D9488',
    offerLabel: listing?.offerLabel || '',
    offerDescription: listing?.offerDescription || '',
    couponCode: listing?.couponCode || '',
    monday: listing?.microsite?.businessHours?.monday || '09:30 AM - 08:30 PM',
    saturday: listing?.microsite?.businessHours?.saturday || '10:00 AM - 08:30 PM',
    sunday: listing?.microsite?.businessHours?.sunday || 'Closed',
    instagram: listing?.microsite?.socialLinks?.instagram || '',
    facebook: listing?.microsite?.socialLinks?.facebook || '',
    youtube: listing?.microsite?.socialLinks?.youtube || '',
  });
  const [savingSite, setSavingSite] = useState(false);

  const [newProd, setNewProd] = useState({ name: '', price: '', originalPrice: '', description: '', imageUrl: '' });
  const [editingProd, setEditingProd] = useState<{ id: string; name: string; price: string; imageUrl: string; description: string } | null>(null);
  const [savingProdEdit, setSavingProdEdit] = useState(false);
  const [uploadingKey, setUploadingKey] = useState<string | null>(null);

  const uploadImageFile = async (key: string, file: File | undefined, onUrl: (url: string) => void) => {
    if (!file || !canEdit) return;
    setUploadingKey(key);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch('/api/upload', { method: 'POST', body: fd });
      const d = await res.json().catch(() => null);
      if (res.ok && d?.url) {
        onUrl(d.url);
      } else {
        alert(d?.error || 'Image upload failed.');
      }
    } catch {
      alert('Network error uploading image.');
    } finally {
      setUploadingKey(null);
    }
  };

  const renderUploadButton = (key: string, onUrl: (url: string) => void) => (
    <label className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl border border-teal-200 dark:border-teal-800 bg-teal-50 dark:bg-teal-950/40 text-teal-700 dark:text-teal-300 font-bold text-[11px] cursor-pointer hover:bg-teal-100 shrink-0">
      <Upload className="w-3.5 h-3.5" />
      <span>{uploadingKey === key ? 'Uploading...' : 'Upload'}</span>
      <input
        type="file"
        accept="image/*"
        disabled={!canEdit || uploadingKey === key}
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          void uploadImageFile(key, f, onUrl);
        }}
      />
    </label>
  );
  const [newService, setNewService] = useState({ title: '', content: '', sectionType: 'services' });
  const [newGallery, setNewGallery] = useState({ title: '', mediaUrl: '' });
  const [newShowcase, setNewShowcase] = useState({
    sectionType: 'stat',
    title: '',
    content: '',
    extra1: '',
    extra2: '',
  });
  const [savingShowcase, setSavingShowcase] = useState(false);

  const addShowcaseItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || !newShowcase.title.trim()) return;
    setSavingShowcase(true);
    try {
      const metadata =
        newShowcase.sectionType === 'review'
          ? { rating: Number(newShowcase.extra1) || 5, timeAgo: newShowcase.extra2.trim() || undefined }
          : newShowcase.sectionType === 'offer'
          ? { discountText: newShowcase.extra1.trim() || undefined }
          : newShowcase.sectionType === 'hero_slide'
          ? { imageUrl: newShowcase.content.trim() || undefined }
          : undefined;
      const res = await fetch(`/api/expo/listings/${listing.id}/sections`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sectionType: newShowcase.sectionType,
          title: newShowcase.title.trim(),
          content: newShowcase.content.trim() || undefined,
          metadata,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) alert(data.error || 'Failed to add showcase item.');
      else {
        setNewShowcase((p) => ({ ...p, title: '', content: '', extra1: '', extra2: '' }));
        onReload();
      }
    } finally {
      setSavingShowcase(false);
    }
  };

  const deleteShowcaseItem = async (sectionId: string) => {
    if (!canEdit) return;
    const res = await fetch(`/api/expo/listings/${listing.id}/sections?sectionId=${encodeURIComponent(sectionId)}`, {
      method: 'DELETE',
    });
    if (res.ok) onReload();
  };

  const saveListingPatch = async (extra: Record<string, any> = {}) => {
    if (!canEdit) return alert('Package expired/suspended — microsite is read-only.');
    setSavingSite(true);
    try {
      const res = await fetch(`/api/expo/listings/${listing.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          brandName: siteForm.brandName,
          category: siteForm.category,
          shortDescription: siteForm.shortDescription,
          fullDescription: siteForm.fullDescription,
          contactNumber: siteForm.contactNumber,
          whatsappNumber: siteForm.whatsappNumber,
          email: siteForm.email,
          websiteUrl: siteForm.websiteUrl,
          address: siteForm.address,
          city: siteForm.city,
          state: siteForm.state,
          googleMapsUrl: siteForm.googleMapsUrl,
          logoUrl: siteForm.logoUrl,
          coverUrl: siteForm.coverUrl,
          bannerUrl: siteForm.bannerUrl,
          primaryColor: siteForm.primaryColor,
          offerLabel: siteForm.offerLabel,
          offerDescription: siteForm.offerDescription,
          couponCode: siteForm.couponCode,
          businessHours: {
            monday: siteForm.monday,
            saturday: siteForm.saturday,
            sunday: siteForm.sunday,
          },
          socialLinks: {
            instagram: siteForm.instagram,
            facebook: siteForm.facebook,
            youtube: siteForm.youtube,
          },
          ...extra,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) alert(data.error || 'Failed to update micro-website.');
      else onReload();
    } finally {
      setSavingSite(false);
    }
  };

  const addProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch(`/api/expo/listings/${listing.id}/products`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: newProd.name,
        price: Number(newProd.price) || 0,
        originalPrice: newProd.originalPrice ? Number(newProd.originalPrice) : undefined,
        description: newProd.description,
        imageUrl: newProd.imageUrl || undefined,
      }),
    });
    const data = await res.json();
    if (!res.ok || !data.success) alert(data.error || 'Failed to add product');
    else {
      setNewProd({ name: '', price: '', originalPrice: '', description: '', imageUrl: '' });
      onReload();
    }
  };

  const deleteProduct = async (productId: string) => {
    const res = await fetch(`/api/expo/listings/${listing.id}/products?productId=${encodeURIComponent(productId)}`, { method: 'DELETE' });
    if (res.ok) onReload();
  };

  const addSection = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch(`/api/expo/listings/${listing.id}/sections`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(newService),
    });
    const data = await res.json();
    if (!res.ok || !data.success) alert(data.error || 'Failed to add section');
    else {
      setNewService({ title: '', content: '', sectionType: 'services' });
      onReload();
    }
  };

  const deleteSection = async (sectionId: string) => {
    const res = await fetch(`/api/expo/listings/${listing.id}/sections?sectionId=${encodeURIComponent(sectionId)}`, { method: 'DELETE' });
    if (res.ok) onReload();
  };

  const addGalleryItem = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch(`/api/expo/listings/${listing.id}/gallery`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(newGallery),
    });
    const data = await res.json();
    if (!res.ok || !data.success) alert(data.error || 'Failed to add gallery item');
    else {
      setNewGallery({ title: '', mediaUrl: '' });
      onReload();
    }
  };

  const deleteGalleryItem = async (itemId: string) => {
    const res = await fetch(`/api/expo/listings/${listing.id}/gallery?itemId=${encodeURIComponent(itemId)}`, { method: 'DELETE' });
    if (res.ok) onReload();
  };

  if (section === 'micro-website') {
    return (
      <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-slate-200 dark:border-zinc-800 p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-zinc-800 pb-4">
          <div>
            <h2 className="text-lg font-black flex items-center gap-2">
              <Globe className="w-5 h-5 text-teal-600" />
              <span>My Micro Website Settings</span>
            </h2>
            <p className="text-xs text-slate-500">Public URL: /expo/{listing.slug}</p>
          </div>
          <Link href={`/expo/${listing.slug}`} target="_blank" className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold inline-flex items-center gap-1.5">
            <ExternalLink className="w-3.5 h-3.5" /> Preview Live Micro-Website
          </Link>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div>
            <label className="block font-bold mb-1">Business Name</label>
            <input type="text" value={siteForm.brandName} onChange={(e) => setSiteForm({ ...siteForm, brandName: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800" />
          </div>
          <div>
            <label className="block font-bold mb-1">Category</label>
            <input type="text" value={siteForm.category} onChange={(e) => setSiteForm({ ...siteForm, category: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800" />
          </div>
          <div>
            <label className="block font-bold mb-1">Contact Phone</label>
            <input type="text" value={siteForm.contactNumber} onChange={(e) => setSiteForm({ ...siteForm, contactNumber: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800" />
          </div>
          <div>
            <label className="block font-bold mb-1">WhatsApp Enquiry Number</label>
            <input type="text" value={siteForm.whatsappNumber} onChange={(e) => setSiteForm({ ...siteForm, whatsappNumber: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800" />
          </div>
          <div>
            <label className="block font-bold mb-1">Logo URL</label>
            <div className="flex items-center gap-1.5">
              <input type="url" value={siteForm.logoUrl} onChange={(e) => setSiteForm({ ...siteForm, logoUrl: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800" />
              {renderUploadButton('site-logo', (url) => setSiteForm((p) => ({ ...p, logoUrl: url })))}
            </div>
          </div>
          <div>
            <label className="block font-bold mb-1">Cover / Banner URL</label>
            <div className="flex items-center gap-1.5">
              <input type="url" value={siteForm.coverUrl} onChange={(e) => setSiteForm({ ...siteForm, coverUrl: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800" />
              {renderUploadButton('site-cover', (url) => setSiteForm((p) => ({ ...p, coverUrl: url, bannerUrl: url })))}
            </div>
          </div>
          <div>
            <label className="block font-bold mb-1">City</label>
            <input type="text" value={siteForm.city} onChange={(e) => setSiteForm({ ...siteForm, city: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800" />
          </div>
          <div>
            <label className="block font-bold mb-1">State</label>
            <input type="text" value={siteForm.state} onChange={(e) => setSiteForm({ ...siteForm, state: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800" />
          </div>
          <div className="sm:col-span-2">
            <label className="block font-bold mb-1">Full Address</label>
            <input type="text" value={siteForm.address} onChange={(e) => setSiteForm({ ...siteForm, address: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800" />
          </div>
          <div>
            <label className="block font-bold mb-1">Google Maps Link</label>
            <input type="url" value={siteForm.googleMapsUrl} onChange={(e) => setSiteForm({ ...siteForm, googleMapsUrl: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800" />
          </div>
          <div>
            <label className="block font-bold mb-1">Brand Accent Color</label>
            <input type="color" value={siteForm.primaryColor} onChange={(e) => setSiteForm({ ...siteForm, primaryColor: e.target.value })} className="h-9 w-20 rounded-xl border border-slate-200 cursor-pointer" />
          </div>
          <div>
            <label className="block font-bold mb-1">Monday - Friday Hours</label>
            <input type="text" value={siteForm.monday} onChange={(e) => setSiteForm({ ...siteForm, monday: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800" />
          </div>
          <div>
            <label className="block font-bold mb-1">Saturday Hours</label>
            <input type="text" value={siteForm.saturday} onChange={(e) => setSiteForm({ ...siteForm, saturday: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800" />
          </div>
          <div>
            <label className="block font-bold mb-1">Instagram URL</label>
            <input type="url" value={siteForm.instagram} onChange={(e) => setSiteForm({ ...siteForm, instagram: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800" />
          </div>
          <div>
            <label className="block font-bold mb-1">Facebook / YouTube URL</label>
            <input type="url" value={siteForm.facebook} onChange={(e) => setSiteForm({ ...siteForm, facebook: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800" />
          </div>
          <div className="sm:col-span-2">
            <label className="block font-bold mb-1">Business Description</label>
            <textarea rows={3} value={siteForm.fullDescription} onChange={(e) => setSiteForm({ ...siteForm, fullDescription: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800" />
          </div>
        </div>

        <Button disabled={!canEdit || savingSite} onClick={() => saveListingPatch()} className="bg-teal-600 hover:bg-teal-700 text-white text-xs font-black rounded-xl px-6">
          <Save className="w-3.5 h-3.5 mr-1.5" />
          {savingSite ? 'Saving...' : canEdit ? 'Publish Micro-Website Updates' : 'Read-Only (Package Expired)'}
        </Button>

        {listing?.microsite?.template === 'boutique-79bakers' && (
          <div className="pt-5 mt-5 border-t border-slate-200 dark:border-zinc-800 space-y-4">
            <div>
              <h3 className="text-sm font-black text-slate-900 dark:text-white">
                Showcase Sections (Stats, Customer Reviews, Special Offers & Story Badges)
              </h3>
              <p className="text-xs text-slate-500">
                Sections with no items stay hidden on your public micro-site until you add real data here.
              </p>
            </div>

            <form onSubmit={addShowcaseItem} className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 text-xs">
              <select
                value={newShowcase.sectionType}
                onChange={(e) => setNewShowcase({ ...newShowcase, sectionType: e.target.value, title: '', content: '', extra1: '', extra2: '' })}
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800"
              >
                <option value="hero_slide">Hero Banner Creative</option>
                <option value="stat">Stat Card (up to 4)</option>
                <option value="review">Customer Review</option>
                <option value="offer">Special Offer Banner</option>
                <option value="about_badge">About Highlight Badge (up to 2)</option>
              </select>
              <input
                type="text"
                required
                value={newShowcase.title}
                onChange={(e) => setNewShowcase({ ...newShowcase, title: e.target.value })}
                placeholder={
                  newShowcase.sectionType === 'hero_slide'
                    ? 'Creative Title (e.g. Dell Offer) *'
                    : newShowcase.sectionType === 'stat'
                    ? 'Value (e.g. 39+) *'
                    : newShowcase.sectionType === 'review'
                    ? 'Customer Name *'
                    : newShowcase.sectionType === 'offer'
                    ? 'Offer Title *'
                    : 'Badge Value (e.g. 1 Year) *'
                }
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800"
              />
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={newShowcase.content}
                  onChange={(e) => setNewShowcase({ ...newShowcase, content: e.target.value })}
                  placeholder={
                    newShowcase.sectionType === 'hero_slide'
                      ? 'Creative Image URL *'
                      : newShowcase.sectionType === 'stat'
                      ? 'Label (e.g. Happy Customers)'
                      : newShowcase.sectionType === 'review'
                      ? 'Review Text'
                      : newShowcase.sectionType === 'offer'
                      ? 'Condition / Details'
                      : 'Badge Label (e.g. Warranty)'
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800"
                />
                {newShowcase.sectionType === 'hero_slide' &&
                  renderUploadButton('showcase-hero-slide', (url) => setNewShowcase((p) => ({ ...p, content: url })))}
              </div>
              <Button type="submit" disabled={!canEdit || savingShowcase} className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs">
                <Plus className="w-3.5 h-3.5 mr-1" /> {savingShowcase ? 'Adding...' : 'Add Section Item'}
              </Button>
              {(newShowcase.sectionType === 'review' || newShowcase.sectionType === 'offer') && (
                <input
                  type="text"
                  value={newShowcase.extra1}
                  onChange={(e) => setNewShowcase({ ...newShowcase, extra1: e.target.value })}
                  placeholder={newShowcase.sectionType === 'review' ? 'Rating (1-5, default 5)' : 'Discount Label (e.g. 15% OFF)'}
                  className="sm:col-span-2 px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800"
                />
              )}
              {newShowcase.sectionType === 'review' && (
                <input
                  type="text"
                  value={newShowcase.extra2}
                  onChange={(e) => setNewShowcase({ ...newShowcase, extra2: e.target.value })}
                  placeholder="Time Ago (e.g. 2 weeks ago)"
                  className="sm:col-span-2 px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800"
                />
              )}
            </form>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {(listing?.microsite?.sections || [])
                .filter((s: any) => ['hero_slide', 'stat', 'review', 'offer', 'about_badge'].includes(s.sectionType))
                .map((s: any) => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="uppercase font-bold text-[10px] px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 mr-1.5">
                        {s.sectionType}
                      </span>
                      <span className="font-bold text-slate-900 dark:text-white">{s.title}</span>
                      {s.content && <span className="text-slate-500 ml-1.5 truncate">— {s.content}</span>}
                    </div>
                    <button
                      type="button"
                      onClick={() => deleteShowcaseItem(s.id)}
                      className="p-1 text-rose-500 hover:bg-rose-50 rounded-lg shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  if (section === 'products-services') {
    const products = listing?.microsite?.products || [];
    const sections = listing?.microsite?.sections || [];
    return (
      <div className="space-y-6">
        <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-slate-200 dark:border-zinc-800 p-6 space-y-4">
          <h2 className="text-base font-black flex items-center gap-2">
            <ShoppingBag className="w-4 h-4 text-teal-600" />
            <span>Products Catalog ({products.length} / {entitlements.maxProducts || 50})</span>
          </h2>
          <form onSubmit={addProduct} className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 text-xs">
            <input type="text" required placeholder="Product Name *" value={newProd.name} onChange={(e) => setNewProd({ ...newProd, name: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800" />
            <input type="number" required placeholder="Price (₹) *" value={newProd.price} onChange={(e) => setNewProd({ ...newProd, price: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800" />
            <div className="flex items-center gap-1.5">
              <input type="url" placeholder="Product Image URL" value={newProd.imageUrl} onChange={(e) => setNewProd({ ...newProd, imageUrl: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800" />
              {renderUploadButton('new-prod', (url) => setNewProd((p) => ({ ...p, imageUrl: url })))}
            </div>
            <Button type="submit" disabled={!canEdit} className="bg-teal-600 text-white font-bold rounded-xl text-xs">
              <Plus className="w-3.5 h-3.5 mr-1" /> Add Product
            </Button>
            <input type="text" placeholder="Short Product Description" value={newProd.description} onChange={(e) => setNewProd({ ...newProd, description: e.target.value })} className="sm:col-span-4 px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800" />
          </form>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {products.map((p: any) =>
              editingProd?.id === p.id ? (
                <form
                  key={p.id}
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!canEdit || !editingProd) return;
                    setSavingProdEdit(true);
                    try {
                      const res = await fetch(`/api/expo/listings/${listing.id}/products`, {
                        method: 'PATCH',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                          productId: editingProd.id,
                          name: editingProd.name.trim(),
                          price: Number(editingProd.price) || 0,
                          imageUrl: editingProd.imageUrl.trim() || null,
                          description: editingProd.description.trim() || null,
                        }),
                      });
                      const data = await res.json();
                      if (!res.ok || !data.success) {
                        alert(data.error || 'Failed to update product.');
                      } else {
                        setEditingProd(null);
                        onReload();
                      }
                    } finally {
                      setSavingProdEdit(false);
                    }
                  }}
                  className="p-3 rounded-2xl border-2 border-teal-500/70 bg-teal-50/40 dark:bg-teal-950/20 space-y-2 text-xs"
                >
                  <div className="grid grid-cols-3 gap-2">
                    <input
                      type="text"
                      required
                      placeholder="Product Name *"
                      value={editingProd.name}
                      onChange={(e) => setEditingProd({ ...editingProd, name: e.target.value })}
                      className="col-span-2 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900"
                    />
                    <input
                      type="number"
                      required
                      placeholder="Price ₹ *"
                      value={editingProd.price}
                      onChange={(e) => setEditingProd({ ...editingProd, price: e.target.value })}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900"
                    />
                  </div>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      placeholder="Product Image URL"
                      value={editingProd.imageUrl}
                      onChange={(e) => setEditingProd({ ...editingProd, imageUrl: e.target.value })}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900"
                    />
                    {renderUploadButton(`edit-prod-${editingProd.id}`, (url) => setEditingProd((prev) => (prev ? { ...prev, imageUrl: url } : prev)))}
                  </div>
                  <input
                    type="text"
                    placeholder="Short Product Description"
                    value={editingProd.description}
                    onChange={(e) => setEditingProd({ ...editingProd, description: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900"
                  />
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingProd(null)}
                      className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-zinc-700 text-slate-600 dark:text-zinc-300 font-bold flex items-center gap-1"
                    >
                      <X className="w-3 h-3" /> Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={savingProdEdit}
                      className="px-3 py-1 rounded-lg bg-teal-600 text-white font-bold flex items-center gap-1"
                    >
                      <Save className="w-3 h-3" /> {savingProdEdit ? 'Saving...' : 'Save'}
                    </button>
                  </div>
                </form>
              ) : (
                <div key={p.id} className="p-3 rounded-2xl border border-slate-200 dark:border-zinc-800 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <div className="font-bold truncate">{p.name}</div>
                    <div className="text-teal-600 font-black">₹{p.price}</div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={!canEdit}
                      onClick={() =>
                        setEditingProd({
                          id: p.id,
                          name: p.name || '',
                          price: String(p.price ?? ''),
                          imageUrl: p.imageUrl || '',
                          description: p.description || '',
                        })
                      }
                      title="Edit product"
                      aria-label={`Edit ${p.name}`}
                      className="text-teal-600 hover:text-teal-800 p-1.5"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      disabled={!canEdit}
                      onClick={() => deleteProduct(p.id)}
                      title="Delete product"
                      aria-label={`Delete ${p.name}`}
                      className="text-rose-500 hover:text-rose-700 p-1.5"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )
            )}
          </div>
        </div>

        <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-slate-200 dark:border-zinc-800 p-6 space-y-4">
          <h2 className="text-base font-black">Services &amp; Custom Storefront Sections ({sections.length})</h2>
          <form onSubmit={addSection} className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
            <input type="text" required placeholder="Service / Section Title *" value={newService.title} onChange={(e) => setNewService({ ...newService, title: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800" />
            <select value={newService.sectionType} onChange={(e) => setNewService({ ...newService, sectionType: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800">
              <option value="services">Service</option>
              <option value="about">Highlight / About</option>
              <option value="testimonials">Customer Testimonial</option>
              <option value="custom">Custom Section</option>
            </select>
            <Button type="submit" disabled={!canEdit} className="bg-teal-600 text-white font-bold rounded-xl text-xs">
              <Plus className="w-3.5 h-3.5 mr-1" /> Add Section
            </Button>
            <textarea rows={2} placeholder="Details..." value={newService.content} onChange={(e) => setNewService({ ...newService, content: e.target.value })} className="sm:col-span-3 px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800" />
          </form>

          <div className="space-y-2">
            {sections.map((s: any) => (
              <div key={s.id} className="p-3 rounded-2xl border border-slate-200 dark:border-zinc-800 flex items-center justify-between gap-3 text-xs">
                <div>
                  <span className="text-[10px] uppercase font-black text-teal-600 mr-2">{s.sectionType}</span>
                  <strong>{s.title}</strong>
                  {s.content && <p className="text-slate-500 mt-0.5">{s.content}</p>}
                </div>
                <button disabled={!canEdit} onClick={() => deleteSection(s.id)} className="text-rose-500 p-1.5"><Trash2 className="w-4 h-4" /></button>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (section === 'gallery') {
    const gallery = listing?.microsite?.gallery || [];
    return (
      <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-slate-200 dark:border-zinc-800 p-6 space-y-4">
        <h2 className="text-base font-black flex items-center gap-2">
          <ImageIcon className="w-4 h-4 text-teal-600" />
          <span>Store Gallery ({gallery.length} / {entitlements.maxGalleryItems || 30})</span>
        </h2>
        <form onSubmit={addGalleryItem} className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
          <div className="flex items-center gap-1.5">
            <input type="url" required placeholder="Image / Media URL *" value={newGallery.mediaUrl} onChange={(e) => setNewGallery({ ...newGallery, mediaUrl: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800" />
            {renderUploadButton('new-gallery', (url) => setNewGallery((p) => ({ ...p, mediaUrl: url })))}
          </div>
          <input type="text" placeholder="Caption (Optional)" value={newGallery.title} onChange={(e) => setNewGallery({ ...newGallery, title: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800" />
          <Button type="submit" disabled={!canEdit} className="bg-teal-600 text-white font-bold rounded-xl text-xs">
            <Plus className="w-3.5 h-3.5 mr-1" /> Add Image
          </Button>
        </form>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {gallery.map((g: any) => (
            <div key={g.id} className="relative rounded-2xl overflow-hidden border border-slate-200 dark:border-zinc-800 h-32 group">
              <img src={g.mediaUrl} alt={g.title || ''} className="w-full h-full object-cover" />
              <button
                disabled={!canEdit}
                onClick={() => deleteGalleryItem(g.id)}
                className="absolute top-2 right-2 p-1.5 rounded-full bg-black/70 text-white opacity-90 hover:bg-rose-600"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // Offers and Promotions
  return (
    <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-slate-200 dark:border-zinc-800 p-6 space-y-5">
      <h2 className="text-base font-black flex items-center gap-2">
        <Tag className="w-4 h-4 text-teal-600" />
        <span>Offers, Coupons &amp; Sponsored Ads Promotions</span>
      </h2>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
        <div>
          <label className="block font-bold mb-1">Offer Headline Banner</label>
          <input type="text" value={siteForm.offerLabel} onChange={(e) => setSiteForm({ ...siteForm, offerLabel: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800" />
        </div>
        <div>
          <label className="block font-bold mb-1">Promo Coupon Code</label>
          <input type="text" value={siteForm.couponCode} onChange={(e) => setSiteForm({ ...siteForm, couponCode: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800" />
        </div>
        <div className="sm:col-span-2">
          <label className="block font-bold mb-1">Offer Description</label>
          <textarea rows={2} value={siteForm.offerDescription} onChange={(e) => setSiteForm({ ...siteForm, offerDescription: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800" />
        </div>
      </div>

      <Button disabled={!canEdit || savingSite} onClick={() => saveListingPatch()} className="bg-teal-600 text-white text-xs font-black rounded-xl px-5">
        <Save className="w-3.5 h-3.5 mr-1.5" /> Update Offer Banner
      </Button>

      <div className="p-4 rounded-2xl bg-slate-50 dark:bg-zinc-800/50 border border-slate-200 dark:border-zinc-700 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div>
          <div className="font-black flex items-center gap-1.5">
            <Megaphone className="w-4 h-4 text-amber-500" />
            <span>Tolee Sponsored Ads ({entitlements.sponsoredAdsMonths || 0} Months Included)</span>
          </div>
          <p className="text-slate-500 mt-0.5">
            {entitlementState?.isActive && entitlements.sponsoredAdsMonths > 0
              ? 'Your package unlocks Sponsored Ads on Tolee Feed, Reels & Marketplace.'
              : 'Sponsored Ads unlock requires an active package with ad duration.'}
          </p>
        </div>
        {entitlementState?.isActive && entitlements.sponsoredAdsMonths > 0 ? (
          <Link href="/ads-manager" className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-black">
            Open Sponsored Ads Manager
          </Link>
        ) : (
          <span className="inline-flex items-center gap-1 text-slate-400 font-bold"><Lock className="w-3.5 h-3.5" /> Locked</span>
        )}
      </div>
    </div>
  );
}
