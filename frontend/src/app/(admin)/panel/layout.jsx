"use client";

import { useEffect, useRef, useState } from "react";
import AuthGuard from "@/components/AuthGuard";
import { useAuth } from "@/context/AuthContext";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import Breadcrumbs, { BreadcrumbProvider } from "@/components/admin/Breadcrumbs";
import PageSearch from "@/components/admin/PageSearch";
import LiveNotifications from "@/components/LiveNotifications";

const ICONS = {
  dashboard: (
    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-4 0a1 1 0 01-1-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 01-1 1" />
    </svg>
  ),
  box: (
    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" />
    </svg>
  ),
  design: (
    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V7z" />
    </svg>
  ),
  orders: (
    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
    </svg>
  ),
  payments: (
    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M3 10h18M7 15h1m4 0h1M5 6h14a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V8a2 2 0 012-2z" />
    </svg>
  ),
  truck: (
    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M8.25 18.75a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h6m-9 0H3.75m0 0v-4.5m0 4.5H2.25m2.25 0v-4.5m0-3.75V6a2.25 2.25 0 012.25-2.25h3a2.25 2.25 0 012.25 2.25v4.5m0 0h3.75m-3.75 0h-3.75M18 18.75a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h1.5m-1.5 0v-4.5m1.5 4.5H21m-1.5 0v-4.5m0 0h-4.5m4.5 0v-4.5a2.25 2.25 0 00-2.25-2.25H15" />
    </svg>
  ),
  employees: (
    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M5.121 17.804A13.937 13.937 0 0112 16c2.5 0 4.847.655 6.879 1.804M15 10a3 3 0 11-6 0 3 3 0 016 0zm6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
    </svg>
  ),
  admins: (
    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
    </svg>
  ),
  messages: (
    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M8.625 12a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0H8.25m4.125 0a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0H12m4.125 0a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0h-.375M21 12c0 4.556-4.03 8.25-9 8.25a9.764 9.764 0 01-2.555-.337A5.972 5.972 0 015.41 20.97a5.969 5.969 0 01-.474-.065 4.48 4.48 0 00.978-2.025c.09-.457-.133-.901-.467-1.226C3.93 16.178 3 14.189 3 12c0-4.556 4.03-8.25 9-8.25s9 3.694 9 8.25z" />
    </svg>
  ),
  learning: (
    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M4.26 10.147a60.436 60.436 0 00-.491 6.347A48.627 48.627 0 0112 20.904a48.627 48.627 0 018.232-4.41 60.46 60.46 0 00-.491-6.347m-15.482 0a50.57 50.57 0 00-2.658-.813A59.905 59.905 0 0112 3.493a59.902 59.902 0 0110.399 5.84c-.896.248-1.783.52-2.658.814m-15.482 0A50.697 50.697 0 0112 13.489a50.702 50.702 0 017.74-3.342M6.75 15a.75.75 0 100-1.5.75.75 0 000 1.5zm0 0v-3.675A55.378 55.378 0 0112 8.443" />
    </svg>
  ),
  assignments: (
    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M17.982 18.725A7.488 7.488 0 0012 15.75a7.488 7.488 0 00-5.982 2.975m11.963 0a9 9 0 10-11.963 0m11.963 0A8.966 8.966 0 0112 21a8.966 8.966 0 01-5.982-2.275M15 9.75a3 3 0 11-6 0 3 3 0 016 0z" />
    </svg>
  ),
  purchaseOrders: (
    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M19.5 14.25v-2.625a3.375 3.375 0 00-3.375-3.375h-1.5A1.125 1.125 0 0113.5 7.125v-1.5a3.375 3.375 0 00-3.375-3.375H8.25m0 12.75h7.5m-7.5 3H12M10.5 2.25H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 00-9-9z" />
    </svg>
  ),
  manufacturers: (
    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M2.25 21h19.5m-18-18v18m10.5-18v18m6-13.5V21M6.75 6.75h.75m-.75 3h.75m-.75 3h.75m3-6h.75m-.75 3h.75m-.75 3h.75M6.75 21v-3.375c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125V21M3 3h12m-.75 4.5H21m-3.75 3.75h.008v.008h-.008v-.008zm0 3h.008v.008h-.008v-.008zm0 3h.008v.008h-.008v-.008z" />
    </svg>
  ),
  attendance: (
    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 012.25-2.25h13.5A2.25 2.25 0 0121 7.5v11.25m-18 0A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75m-18 0v-7.5A2.25 2.25 0 015.25 9h13.5A2.25 2.25 0 0121 11.25v7.5m-9-6h.008v.008H12v-.008zM12 15h.008v.008H12V15zm0 2.25h.008v.008H12v-.008zM9.75 15h.008v.008H9.75V15zm0 2.25h.008v.008H9.75v-.008zM7.5 15h.008v.008H7.5V15zm0 2.25h.008v.008H7.5v-.008zm6.75-4.5h.008v.008h-.008v-.008zm0 2.25h.008v.008h-.008V15zm0 2.25h.008v.008h-.008v-.008zm2.25-4.5h.008v.008H16.5v-.008zm0 2.25h.008v.008H16.5V15z" />
    </svg>
  ),
  partners: (
    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" />
    </svg>
  ),
  deletion: (
    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M14.74 9l-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 01-2.244 2.077H8.084a2.25 2.25 0 01-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 00-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 013.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 00-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 00-7.5 0" />
    </svg>
  ),
  map: (
    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 6.75V15m6-6v8.25m.503 3.498 4.875-2.437c.381-.19.622-.58.622-1.006V4.82c0-.836-.88-1.38-1.628-1.006l-3.869 1.934c-.317.159-.69.159-1.006 0L9.503 3.804a1.125 1.125 0 0 0-1.006 0L3.622 6.241C3.24 6.43 3 6.822 3 7.248v9.986c0 .836.88 1.38 1.628 1.006l3.869-1.934c.317-.159.69-.159 1.006 0l4.994 2.497c.317.158.69.158 1.006 0Z" />
    </svg>
  ),
  pin: (
    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M12 21c-4.556-4.03-7-7.828-7-11a7 7 0 1114 0c0 3.172-2.444 6.97-7 11z" />
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M12 12.5a2.5 2.5 0 100-5 2.5 2.5 0 000 5z" />
    </svg>
  ),
  meetings: (
    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
    </svg>
  ),
  requests: (
    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
    </svg>
  ),
  notifications: (
    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M14.857 17.082a23.848 23.848 0 005.454-1.31A8.967 8.967 0 0118 9.75v-.7V9A6 6 0 006 9v.75a8.967 8.967 0 01-2.312 6.022c1.733.64 3.56 1.085 5.455 1.31m5.714 0a24.255 24.255 0 01-5.714 0m5.714 0a3 3 0 11-5.714 0" />
    </svg>
  ),
  broadcast: (
    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0A17.933 17.933 0 0112 21.75c-2.676 0-5.216-.584-7.499-1.632z" />
    </svg>
  ),
  homepage: (
    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M2.25 12l8.954-8.955c.44-.439 1.152-.439 1.591 0L21.75 12M4.5 9.75v10.125c0 .621.504 1.125 1.125 1.125H9.75v-4.875c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125V21h4.125c.621 0 1.125-.504 1.125-1.125V9.75M8.25 21h8.25" />
    </svg>
  ),
  careers: (
    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M20.25 14.15v4.25c0 1.094-.787 2.036-1.872 2.18-2.087.277-4.216.42-6.378.42s-4.291-.143-6.378-.42c-1.085-.144-1.872-1.086-1.872-2.18v-4.25m16.5 0a2.18 2.18 0 00.75-1.661V8.706c0-1.081-.768-2.015-1.837-2.175a48.114 48.114 0 00-3.413-.387m4.5 8.006c-.194.165-.42.295-.673.38A23.978 23.978 0 0112 15.75c-2.648 0-5.195-.429-7.577-1.22a2.016 2.016 0 01-.673-.38m0 0A2.18 2.18 0 013 12.489V8.706c0-1.081.768-2.015 1.837-2.175a48.111 48.111 0 013.413-.387m7.5 0V5.25A2.25 2.25 0 0013.5 3h-3a2.25 2.25 0 00-2.25 2.25v.894m7.5 0a48.667 48.667 0 00-7.5 0M12 12.75h.008v.008H12v-.008z" />
    </svg>
  ),
  email: (
    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M21.75 6.75v10.5a2.25 2.25 0 01-2.25 2.25h-15a2.25 2.25 0 01-2.25-2.25V6.75m19.5 0A2.25 2.25 0 0019.5 4.5h-15a2.25 2.25 0 00-2.25 2.25m19.5 0v.243a2.25 2.25 0 01-1.07 1.916l-7.5 4.615a2.25 2.25 0 01-2.36 0L3.32 8.91a2.25 2.25 0 01-1.07-1.916V6.75" />
    </svg>
  ),
  settings: (
    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.066 2.573c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.573 1.066c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.066-2.573c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
    </svg>
  ),
  others: (
    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M12 6.75h.007v.008H12V6.75zm0 5.25h.007v.008H12V12zm0 5.25h.007v.008H12v-.008z" />
    </svg>
  ),
  warehouse: (
    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M2.25 21V9.75L12 3l9.75 6.75V21H2.25z" />
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M6 21v-6h4.5v6M13.5 12h4.5v4.5h-4.5z" />
    </svg>
  ),
  analysis: (
    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M3 3v18h18M7 15l4-4 3 3 5-6" />
    </svg>
  ),
  chevron: (
    <svg className="w-3.5 h-3.5 transition-transform" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" d="m8.25 4.5 7.5 7.5-7.5 7.5" />
    </svg>
  ),
};

// Flat entries are standalone links. Group entries render as a
// minimisable tab — click to expand/collapse its children — so related
// pages (Products, Users, Settings) don't each need their own row in the
// sidebar all the time.
const NAV_ITEMS = [
  { label: "Dashboard", href: "/panel", icon: ICONS.dashboard },
  // Marg Products and the product lists (codes, licences, HSN) open from inside Products
  { label: "Products", href: "/panel/products", permission: "products_view", icon: ICONS.box },
  { label: "Orders", href: "/panel/orders", permission: "orders_view", icon: ICONS.orders },
  // opens from the Orders page; listed here only for packers who can't see Orders
  { label: "Packing", href: "/panel/packing", permission: "packing_edit", hideWith: "orders_view", icon: ICONS.orders },
  { label: "Quotations", href: "/panel/quotations", permission: ["quotations_view", "quotations_edit"], icon: ICONS.orders },
  // opens from the Partners page and the Dashboard; listed here only for those who can't see Partners
  { label: "Payments", href: "/panel/users/payments", permission: "payments_view", hideWith: "partners_view", icon: ICONS.payments },
  { label: "Day Book 2025-26", href: "/panel/marg-daybook", permission: "marg_accounts_view", icon: ICONS.orders },
  // sales, customers, suppliers, products, customer ratings and every Marg bill, as tabs inside
  { label: "Analysis", href: "/panel/marg-analysis", permission: ["marg_analysis_view", "marg_bills_view", "freight_bills_view"], icon: ICONS.analysis },
  // Government websites' notices (CDSCO, CBIC GST, GST Council, DoP), for every admin and staff member.
  { label: "Official Updates", href: "/panel/official-updates", icon: ICONS.learning },
  { label: "Cheque Register", href: "/panel/cheque-register", permission: ["cheques_view", "cheques_edit"], icon: ICONS.orders },
  { label: "Bank Statements", href: "/panel/bank-statements", permission: "bank_statements_view", icon: ICONS.payments },
  { label: "AI Usage", href: "/panel/ai-usage", adminOnly: true, icon: ICONS.analysis },
  { label: "App Versions", href: "/panel/app-versions", adminOnly: true, icon: ICONS.analysis },
  {
    // Supply chain: stock, what needs ordering, and the purchase orders.
    label: "SCM",
    icon: ICONS.truck,
    group: [
      { label: "Marg Stock", href: "/panel/marg-stock", permission: "marg_stock_view" },
      { label: "Demand & reorder", href: "/panel/demand", permission: "marg_analysis_view" },
      { label: "Purchase Orders", href: "/panel/purchase-orders", permission: "purchase_orders_view" },
      { label: "PO Master List", href: "/panel/purchase-order-master", permission: "purchase_orders_view" },
      { label: "Product Specifications", href: "/panel/product-specifications", permission: "purchase_orders_view" },
      { label: "Set Product Specs", href: "/panel/po-specifications", permission: "purchase_orders_view" },
      { label: "Manufacturers", href: "/panel/manufacturers", permission: "manufacturers_view" },
      // the transporters (by mode) orders ship with and freight bills are from
      { label: "Transports", href: "/panel/transports", permission: "transports_edit" },
    ],
  },
  {
    // the people who work here: staff (attendance opens from Employees), the
    // dispatch team, admins, and each employee's own attendance and leave
    label: "Team",
    href: "/panel/team", // the group's own page: every Team page with what's waiting
    icon: ICONS.employees,
    group: [
      { label: "Employees", href: "/panel/employees", permission: "employees_view" },
      { label: "Dispatch Team", href: "/panel/dispatch-team", permission: "employees_view" },
      { label: "Admins", href: "/panel/admins", permission: "admins_view" },
      { label: "My Attendance", href: "/panel/my-attendance", employeeOnly: true },
      { label: "My Leaves & Missed Punch", href: "/panel/my-leaves", employeeOnly: true },
    ],
  },
  {
    label: "Users",
    icon: ICONS.partners,
    group: [
      { label: "Partners", href: "/panel/users", permission: "partners_view" },
      { label: "Visitors", href: "/panel/visitors", permission: "partners_view" },
      // opens from the Partners page; listed here only for those who can't see Partners
      { label: "Deletion Requests", href: "/panel/users/deletion-requests", permission: "deletion_requests_view", hideWith: "partners_view" },
      { label: "Doctors Map", href: "/panel/doctors-map", permission: "partners_view" },
      // opens from the Partners page; listed here only for those who can't see Partners
      { label: "Marg Parties", href: "/panel/marg-parties", permission: "marg_master_view", hideWith: "partners_view" },
      { label: "Marg Accounts", href: "/panel/marg-ledger", permission: "marg_accounts_view" },
    ],
  },
  {
    label: "Design",
    icon: ICONS.design,
    group: [
      { label: "Homepage", href: "/panel/homepage", permission: "homepage_view" },
      { label: "Graphics Design", href: "/panel/graphics-design", permission: "graphics_design_view" },
      { label: "Email Templates", href: "/panel/email-templates", permission: "email_templates_view" },
    ],
  },
  {
    label: "Others",
    icon: ICONS.others,
    group: [
      { label: "Assignments", href: "/panel/assignments", permission: "assignments_view" },
      { label: "Meetings", href: "/panel/meetings", permission: "meetings_view" },
      // opens from the Partners page (Requests); listed here only for those who can't see Partners
      { label: "Requests", href: "/panel/users/requests?kind=app", permission: "requests_view", hideWith: "partners_view" },
      { label: "Careers", href: "/panel/careers", permission: "careers_view" },
      { label: "Product Assistant", href: "/panel/product-assistant", adminOnly: true },
      { label: "Stock Agent", href: "/panel/stock-agent", adminOnly: true },
    ],
  },
];

// Links shown in the top navbar instead of the side rail — icon-only, with
// the label revealed as a tooltip on hover. Add more standalone top-level
// links here over time without crowding the sidebar.
const TOP_NAV_ITEMS = [
  { label: "Attendance", href: "/panel/attendance", permission: "etime_view", icon: ICONS.attendance },
  { label: "Messages", href: "/panel/chat", icon: ICONS.messages },
  { label: "Learning", href: "/panel/learning", permission: "learning_view", icon: ICONS.learning },
  { label: "Settings", href: "/panel/settings", permission: "settings_view", icon: ICONS.settings },
];

// Icon-only top navbar buttons that open a dropdown menu on click instead of
// linking straight through.
const TOP_DROPDOWNS = [
  {
    label: "Broadcast",
    icon: ICONS.broadcast,
    openOnHover: true,
    items: [
      { label: "Create New Broadcast", href: "/panel/notifications", permission: "notifications_view" },
      { label: "Broadcast Lists", href: "/panel/broadcast-lists", permission: "broadcast_lists_view" },
      { label: "Recent Notifications", href: "/panel/notification-history", permission: "notifications_view" },
    ],
  },
  {
    label: "Warehouse",
    icon: ICONS.warehouse,
    // Opens on hover (in addition to click, like every other dropdown) —
    // a quick-glance menu people reach for often enough to skip the click.
    openOnHover: true,
    items: [
      { label: "Warehouse Layout", href: "/warehouse", permission: "warehouse_view", newTab: true },
      { label: "Warehouse Inventory", href: "/panel/warehouse-inventory", permission: "warehouse_view" },
      { label: "Warehouse View", href: "/warehouse/view", permission: "warehouse_view", newTab: true },
    ],
  },
  {
    label: "Purchase Orders",
    icon: ICONS.purchaseOrders,
    openOnHover: true,
    items: [
      { label: "Purchase Orders", href: "/panel/purchase-orders", permission: "purchase_orders_view" },
      { label: "PO Master List", href: "/panel/purchase-order-master", permission: "purchase_orders_view" },
      { label: "Product Specifications", href: "/panel/product-specifications", permission: "purchase_orders_view" },
      { label: "Set Product Specs", href: "/panel/po-specifications", permission: "purchase_orders_view" },
      { label: "Manufacturers", href: "/panel/manufacturers", permission: "manufacturers_view" },
    ],
  },
];

// Pages that open from inside another page rather than the menu, each under
// its parent page — for the breadcrumbs (Dashboard › Users › Partners ›
// Payments, every step a link) and the page search. keywords: other words
// people look for it by (its old name, what's on it).
const INNER_PAGES = [
  // Products
  { href: "/panel/products/codes", label: "Inventory codes & zones", parent: "/panel/products", permission: "products_view", keywords: "warehouse zones sku form codes inventory code" },
  { href: "/panel/products/licences", label: "Licence types", parent: "/panel/products", permission: "products_view", keywords: "license drug food cosmetic" },
  { href: "/panel/products/hsn", label: "HSN & GST", parent: "/panel/products", permission: "products_view", keywords: "hsn search hsn codes gst rates tax lookup" },
  { href: "/panel/products/visibility", label: "Visibility", parent: "/panel/products", permission: "partners_view", keywords: "product visibility hide exclusive who sees" },
  { href: "/panel/marg-products", label: "Marg Products", parent: "/panel/products", permission: "marg_master_view", keywords: "marg item master batches stock" },
  // Orders
  { href: "/panel/orders/new", label: "New order", parent: "/panel/orders", permission: "orders_edit", keywords: "create order place order" },
  { href: "/panel/orders/drafts", label: "Unfinished orders", parent: "/panel/orders", permission: "orders_edit", keywords: "drafts saved orders" },
  { href: "/panel/packing", label: "Packing", parent: "/panel/orders", permission: "packing_edit", keywords: "dispatch pack to pack packed" },
  // Analysis
  { href: "/panel/marg-analysis/daily", label: "Day to day", parent: "/panel/marg-analysis", permission: "marg_analysis_view", keywords: "daily sales today" },
  { href: "/panel/marg-analysis/net-sales", label: "Sales", parent: "/panel/marg-analysis", permission: "marg_analysis_view", keywords: "net sales month by month credit notes" },
  { href: "/panel/marg-analysis/freight", label: "Freight", parent: "/panel/marg-analysis", permission: "marg_analysis_view", keywords: "freight charges" },
  { href: "/panel/marg-analysis/customers", label: "Customers", parent: "/panel/marg-analysis", permission: "marg_analysis_view", keywords: "customer analysis top customers slipping cities" },
  { href: "/panel/marg-analysis/customer-ratings", label: "Customer ratings", parent: "/panel/marg-analysis", permission: "marg_analysis_view", keywords: "ratings score h-index loyalty" },
  { href: "/panel/marg-analysis/suppliers", label: "Suppliers & purchases", parent: "/panel/marg-analysis", permission: "marg_analysis_view", keywords: "purchases suppliers manufacturers" },
  { href: "/panel/marg-analysis/products", label: "Product sales", parent: "/panel/marg-analysis", permission: "marg_analysis_view", keywords: "products ranking rising falling not selling" },
  { href: "/panel/marg-analysis/forms", label: "Product forms", parent: "/panel/marg-analysis", permission: "marg_analysis_view", keywords: "forms liquids syrups suspensions dry syrup solution ml pack size gross profit margin" },
  { href: "/panel/marg-analysis/years", label: "Year by year", parent: "/panel/marg-analysis", permission: "marg_analysis_view", keywords: "years compare financial year" },
  { href: "/panel/marg-analysis/bills", label: "Bills", parent: "/panel/marg-analysis", permission: "marg_bills_view", keywords: "marg bills all bills invoices sale bills purchase bills credit notes" },
  { href: "/panel/marg-analysis/freight-bills", label: "Freight bills", parent: "/panel/marg-analysis", permission: "freight_bills_view", keywords: "transporter bills freight charges dispatch" },
  // Partners
  { href: "/panel/users/requests", label: "Requests", parent: "/panel/users", permission: ["partners_view", "requests_view"], keywords: "partnership requests become a partner partner requests app requests" },
  { href: "/panel/users/payments", label: "Payments", parent: "/panel/users", permission: "payments_view", keywords: "payment screenshots verify payments" },
  { href: "/panel/users/deletion-requests", label: "Deletion requests", parent: "/panel/users", permission: "deletion_requests_view", keywords: "delete account remove account" },
  { href: "/panel/marg-parties", label: "Marg Parties", parent: "/panel/users", permission: "marg_master_view", keywords: "ledger accounts marg party rid" },
  { href: "/panel/users?view=map", label: "Partner map", parent: "/panel/users", permission: "partners_view", keywords: "map partners map states cities" },
  // Employees
  { href: "/panel/employees/roles", label: "Roles", parent: "/panel/employees", permission: "employees_view", keywords: "staff roles permissions sales accounts purchase who can do what" },
  { href: "/panel/attendance", label: "Attendance", parent: "/panel/employees", permission: "etime_view", keywords: "etime punch late fingerprint" },
];

// Every page with where it sits, for the breadcrumbs: the inner pages first
// (they name their parent), then the sidebar, then the top bar.
const BREADCRUMB_ENTRIES = dedupe([
  ...INNER_PAGES.filter((e) => !e.href.includes("?")),
  ...NAV_ITEMS.flatMap((item) =>
    item.group
      ? [
          // a group with a page of its own: its pages climb to it (Team › Employees)
          ...(item.href ? [{ href: item.href, label: item.label }] : []),
          ...item.group.map((c) => (item.href ? { href: c.href, label: c.label, parent: item.href } : { href: c.href, label: c.label, group: item.label })),
        ]
      : [{ href: item.href, label: item.label }]
  ),
  ...TOP_NAV_ITEMS.map((item) => ({ href: item.href, label: item.label })),
  ...TOP_DROPDOWNS.flatMap((d) => d.items.map((c) => ({ href: c.href, label: c.label, group: d.label }))),
].filter((e) => e.href?.startsWith("/panel")));

function dedupe(list) {
  const seen = new Set();
  return list.filter((e) => (seen.has(e.href) ? false : (seen.add(e.href), true)));
}

export default function AdminLayout({ children }) {
  const { user, logout } = useAuth();
  const pathname = usePathname();

  const isActive = (href) => {
    if (href === "/panel") return pathname === "/panel";
    return pathname.startsWith(href);
  };

  const isAdmin = user?.role === "admin";
  const userPermissions = user?.permissions || [];

  const canSee = (item) => {
    // hideWith: reached from another page this user can open, so not listed
    if (item.hideWith && (isAdmin || userPermissions.includes(item.hideWith))) return false;
    if (item.adminOnly) return isAdmin;
    if (item.employeeOnly) return !isAdmin;
    // permission: one key, or a list of which any one will do
    if (item.permission)
      return isAdmin || [].concat(item.permission).some((p) => userPermissions.includes(p));
    return true;
  };

  // Groups collapse to their visible children only; a group with nothing
  // visible inside it (e.g. every child is admin-only and this is an
  // employee) is dropped entirely rather than showing an empty tab.
  const visibleNavItems = NAV_ITEMS.map((item) =>
    item.group ? { ...item, group: item.group.filter(canSee) } : item
  ).filter((item) => (item.group ? item.group.length > 0 : canSee(item)));

  const visibleTopNavItems = TOP_NAV_ITEMS.filter(canSee);

  // every page this user can open, with where it lives, for the page search
  const searchPages = (() => {
    const byHref = new Map(BREADCRUMB_ENTRIES.map((e) => [e.href, e]));
    const whereOf = (e) => {
      const up = [];
      let cur = e.parent && byHref.get(e.parent);
      for (let i = 0; cur && i < 5; i++) {
        up.unshift(cur.label);
        if (!cur.parent && cur.group) up.unshift(cur.group);
        cur = cur.parent && byHref.get(cur.parent);
      }
      return up.join(" › ");
    };
    const out = [
      ...INNER_PAGES.filter(canSee).map((e) => ({ href: e.href, label: e.label, where: whereOf(e), keywords: e.keywords })),
      ...NAV_ITEMS.flatMap((item) =>
        item.group
          ? [
              ...(item.href && item.group.some(canSee) ? [{ href: item.href, label: item.label, where: "Sidebar", keywords: item.group.map((c) => c.label).join(" ") }] : []),
              ...item.group.filter(canSee).map((c) => ({ href: c.href, label: c.label, where: `Sidebar › ${item.label}` })),
            ]
          : canSee(item) ? [{ href: item.href, label: item.label, where: "Sidebar" }] : [],
      ),
      ...TOP_NAV_ITEMS.filter(canSee).map((i) => ({ href: i.href, label: i.label, where: "Top bar" })),
      ...TOP_DROPDOWNS.flatMap((d) => d.items.filter(canSee).map((c) => ({ href: c.href, label: c.label, where: `Top bar › ${d.label}` }))),
    ];
    // inner pages come first, so a page also in the menu keeps its real home
    return dedupe(out);
  })();

  const visibleTopDropdowns = TOP_DROPDOWNS.map((d) => ({ ...d, items: d.items.filter(canSee) })).filter(
    (d) => d.items.length > 0
  );

  const [openDropdown, setOpenDropdown] = useState(null);
  const dropdownRef = useRef(null);

  useEffect(() => {
    if (!openDropdown) return;
    const handleClickOutside = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setOpenDropdown(null);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [openDropdown]);

  const groupIsActive = (item) => (item.href && isActive(item.href)) || item.group.some((child) => isActive(child.href));

  const [openGroups, setOpenGroups] = useState(() => {
    const initial = {};
    visibleNavItems.forEach((item) => {
      if (item.group && groupIsActive(item)) initial[item.label] = true;
    });
    return initial;
  });

  const toggleGroup = (label) =>
    setOpenGroups((prev) => ({ ...prev, [label]: !prev[label] }));

  // Phones, tablets and touch screens: the sidebar is a slide-in menu
  // opened from the top bar (the hover rail needs a mouse).
  const [menuOpen, setMenuOpen] = useState(false);

  const displayName = user?.username || user?.phone_number || "";
  const roleLabel = isAdmin ? "Admin" : "Staff";

  return (
    <AuthGuard allowedRoles={["admin", "employee"]}>
      <BreadcrumbProvider>
      <div className="min-h-screen bg-gray-50 flex">
        {/* Sidebar — collapsed to an icon rail by default, expands on hover.
            Fixed + overlays content (main content's margin stays at the
            collapsed width) so hovering never reflows the page. */}
        <aside className="group w-16 hover:w-60 bg-gray-900 text-white hidden desk:flex flex-col fixed inset-y-0 left-0 z-30 overflow-hidden transition-all duration-200 ease-in-out hover:shadow-2xl">
          <div className="px-5 py-5 border-b border-gray-800">
            <Link href="/panel" className="flex items-center gap-2">
              <div className="w-7 h-7 flex-shrink-0 rounded-md bg-white/10 flex items-center justify-center font-bold text-sm group-hover:hidden">
                M
              </div>
              <span className="hidden group-hover:flex items-center gap-2 whitespace-nowrap">
                <Image
                  src="/Moulins Logo High Res - V2.png"
                  alt="Moulins"
                  width={100}
                  height={32}
                  className="h-7 w-auto brightness-0 invert"
                />
                <span className="text-xs text-gray-400 font-medium uppercase tracking-wider">
                  {roleLabel}
                </span>
              </span>
            </Link>
          </div>

          <nav className="no-scrollbar flex-1 px-3 py-4 space-y-1 overflow-y-auto overflow-x-hidden">
            {visibleNavItems.map((item) => {
              if (item.group) {
                const open = !!openGroups[item.label];
                const active = groupIsActive(item);
                return (
                  <div key={item.label}>
                    {item.href ? (
                      // a group with its own page: the name opens the page,
                      // the chevron opens its quick links
                      <div className={`w-full flex items-center rounded-lg text-sm font-medium transition-colors ${
                        isActive(item.href) || (active && !open) ? "bg-white/10 text-white" : "text-gray-400 hover:text-white hover:bg-white/5"
                      }`}>
                        <Link href={item.href} className="flex-1 min-w-0 flex items-center gap-3 px-3 py-2.5">
                          <span className="flex-shrink-0">{item.icon}</span>
                          <span className="hidden group-hover:inline whitespace-nowrap">{item.label}</span>
                        </Link>
                        <button type="button" onClick={() => toggleGroup(item.label)} aria-expanded={open}
                          aria-label={open ? `Hide ${item.label} links` : `Show ${item.label} links`} title={open ? "Hide links" : "Show links"}
                          className="hidden group-hover:flex items-center justify-center size-8 mr-1 rounded-md text-gray-400 hover:text-white hover:bg-white/10">
                          <span className={`transition-transform ${open ? "rotate-90" : ""}`}>{ICONS.chevron}</span>
                        </button>
                      </div>
                    ) : (
                    <button
                      onClick={() => toggleGroup(item.label)}
                      className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                        active && !open
                          ? "bg-white/10 text-white"
                          : "text-gray-400 hover:text-white hover:bg-white/5"
                      }`}
                    >
                      <span className="flex-shrink-0">{item.icon}</span>
                      <span className="hidden group-hover:inline flex-1 text-left whitespace-nowrap">
                        {item.label}
                      </span>
                      <span className={`hidden group-hover:inline ${open ? "rotate-90" : ""}`}>
                        {ICONS.chevron}
                      </span>
                    </button>
                    )}
                    {open && (
                      <div className="hidden group-hover:block mt-1 ml-4 pl-4 border-l border-gray-800 space-y-1">
                        {item.group.map((child) => {
                          const childActive = isActive(child.href);
                          return (
                            <Link
                              key={child.href}
                              href={child.href}
                              {...(child.newTab ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                              className={`block px-3 py-2 rounded-lg text-sm font-medium whitespace-nowrap transition-colors ${
                                childActive
                                  ? "bg-white/10 text-white"
                                  : "text-gray-400 hover:text-white hover:bg-white/5"
                              }`}
                            >
                              {child.label}
                            </Link>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              }

              const active = isActive(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                    active
                      ? "bg-white/10 text-white"
                      : "text-gray-400 hover:text-white hover:bg-white/5"
                  }`}
                >
                  <span className="flex-shrink-0">{item.icon}</span>
                  <span className="hidden group-hover:inline whitespace-nowrap">{item.label}</span>
                </Link>
              );
            })}
          </nav>

          <div className="px-3 py-4 border-t border-gray-800 space-y-3">
            <Link
              href="/"
              className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium text-gray-400 hover:text-white hover:bg-white/5 transition-colors"
            >
              <svg className="w-5 h-5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M10.5 19.5 3 12m0 0 7.5-7.5M3 12h18" />
              </svg>
              <span className="hidden group-hover:inline whitespace-nowrap">Back to Website</span>
            </Link>
            <div className="hidden group-hover:block px-3">
              <p className="text-sm text-gray-300 font-medium truncate">
                {displayName}
              </p>
              <p className="text-xs text-gray-500 truncate">
                {user?.phone_number}
              </p>
            </div>
            <button
              onClick={logout}
              className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium text-gray-400 hover:text-white hover:bg-white/5 transition-colors"
            >
              <svg className="w-5 h-5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
              </svg>
              <span className="hidden group-hover:inline whitespace-nowrap">Logout</span>
            </button>
          </div>
        </aside>

        {/* Main content — margin matches the sidebar's collapsed width;
            the sidebar overlays content (fixed + z-30) while hover-expanded
            rather than pushing it, so nothing reflows on hover. */}
        <div className="flex-1 min-w-0 desk:ml-16">
          {/* Top navbar — standalone links that don't belong in the side
              rail — icon + label always shown. */}
          <header className="h-14 bg-white border-b border-gray-200 flex items-center justify-end gap-2 sm:gap-3 px-3 sm:px-6 sticky top-0 z-20">
            <button
              onClick={() => setMenuOpen(true)}
              aria-label="Open menu"
              className="desk:hidden -ml-1 w-10 h-10 flex items-center justify-center rounded-lg text-gray-600 hover:bg-gray-100 shrink-0"
            >
              <svg className="w-6 h-6" fill="none" stroke="currentColor" strokeWidth={1.8} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25h16.5" />
              </svg>
            </button>
            <Breadcrumbs entries={BREADCRUMB_ENTRIES} />
            <PageSearch pages={searchPages} />
            {visibleTopDropdowns.map((dropdown) => {
              const open = openDropdown === dropdown.label;
              return (
                <div
                  key={dropdown.label}
                  className="relative hidden md:block"
                  ref={open ? dropdownRef : null}
                  {...(dropdown.openOnHover
                    ? {
                        onMouseEnter: () => setOpenDropdown(dropdown.label),
                        onMouseLeave: () => setOpenDropdown((prev) => (prev === dropdown.label ? null : prev)),
                      }
                    : {})}
                >
                  <button
                    onClick={() => setOpenDropdown(open ? null : dropdown.label)}
                    className={`flex items-center gap-2 px-2.5 h-9 rounded-lg text-sm font-medium transition-colors ${
                      open
                        ? "bg-gray-100 text-gray-900"
                        : "text-gray-500 hover:text-gray-900 hover:bg-gray-50"
                    }`}
                  >
                    {dropdown.icon}
                    <span className="whitespace-nowrap hidden xl:inline">{dropdown.label}</span>
                  </button>
                  {open && (
                    // pt-2 (not mt-2 on the panel below) keeps the hoverable
                    // area contiguous from the button down through the panel
                    // — a margin gap here would be a dead zone that fires
                    // mouseleave before the cursor ever reaches the menu.
                    <div className="absolute left-1/2 -translate-x-1/2 top-full pt-2 w-56 z-30">
                      <div className="bg-white border border-gray-200 rounded-lg shadow-lg py-1.5">
                        {dropdown.items.map((item) => (
                          <Link
                            key={item.label}
                            href={item.href}
                            {...(item.newTab ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                            onClick={() => setOpenDropdown(null)}
                            className="block px-4 py-2 text-sm text-gray-700 hover:bg-gray-50 hover:text-gray-900"
                          >
                            {item.label}
                          </Link>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
            {visibleTopNavItems.map((item) => {
              const active = isActive(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  title={item.label}
                  className={`hidden md:flex items-center gap-2 px-2.5 h-9 rounded-lg text-sm font-medium transition-colors ${
                    active
                      ? "bg-gray-100 text-gray-900"
                      : "text-gray-500 hover:text-gray-900 hover:bg-gray-50"
                  }`}
                >
                  {item.icon}
                  <span className="whitespace-nowrap hidden xl:inline">{item.label}</span>
                </Link>
              );
            })}
          </header>
          <main className="p-3 sm:p-6">{children}</main>
          <LiveNotifications />
        </div>
      </div>
      {menuOpen && (
        <MobileMenu
          onClose={() => setMenuOpen(false)}
          navItems={visibleNavItems}
          topDropdowns={visibleTopDropdowns}
          topItems={visibleTopNavItems}
          isActive={isActive}
          openGroups={openGroups}
          toggleGroup={toggleGroup}
          roleLabel={roleLabel}
          displayName={displayName}
          phone={user?.phone_number}
          logout={logout}
        />
      )}
      </BreadcrumbProvider>
    </AuthGuard>
  );
}

// The sidebar as a slide-in menu for phones, tablets and touch screens:
// full labels, groups open on tap, plus the top bar's links (hidden there on
// small screens). Closes on a link, the backdrop, the X or Escape.
function MobileMenu({ onClose, navItems, topDropdowns, topItems, isActive, openGroups, toggleGroup, roleLabel, displayName, phone, logout }) {
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  const linkClass = (active) =>
    `flex items-center gap-3 px-3 py-3 rounded-lg text-sm font-medium transition-colors ${
      active ? "bg-white/10 text-white" : "text-gray-300 hover:text-white hover:bg-white/5"
    }`;
  const groups = [
    ...navItems,
    ...topDropdowns.map((d) => ({ label: d.label, icon: d.icon, group: d.items })),
    ...topItems,
  ];

  return (
    <div className="desk:hidden fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label="Menu">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <aside className="absolute inset-y-0 left-0 w-72 max-w-[85vw] bg-gray-900 text-white flex flex-col shadow-2xl">
        <div className="px-4 h-14 flex items-center justify-between border-b border-gray-800 shrink-0">
          <Link href="/panel" onClick={onClose} className="flex items-center gap-2">
            <Image src="/Moulins Logo High Res - V2.png" alt="Moulins" width={100} height={32} className="h-7 w-auto brightness-0 invert" />
            <span className="text-xs text-gray-400 font-medium uppercase tracking-wider">{roleLabel}</span>
          </Link>
          <button onClick={onClose} aria-label="Close menu" className="w-10 h-10 flex items-center justify-center rounded-lg text-gray-400 hover:text-white hover:bg-white/5">
            <svg className="w-6 h-6" fill="none" stroke="currentColor" strokeWidth={1.8} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <nav className="no-scrollbar flex-1 px-3 py-3 space-y-1 overflow-y-auto">
          {groups.map((item) => {
            if (item.group) {
              const open = !!openGroups[item.label];
              const active = (item.href && isActive(item.href)) || item.group.some((c) => isActive(c.href));
              return (
                <div key={`g-${item.label}`}>
                  {item.href ? (
                    <div className={`w-full ${linkClass(isActive(item.href) || (active && !open))} !p-0`}>
                      <Link href={item.href} onClick={onClose} className="flex-1 flex items-center gap-3 px-3 py-2.5">
                        <span className="flex-shrink-0">{item.icon}</span>
                        <span className="flex-1 text-left">{item.label}</span>
                      </Link>
                      <button type="button" onClick={() => toggleGroup(item.label)} aria-expanded={open} aria-label={`Show ${item.label} links`}
                        className="flex items-center justify-center size-10 rounded-md hover:bg-white/10">
                        <span className={`transition-transform ${open ? "rotate-90" : ""}`}>{ICONS.chevron}</span>
                      </button>
                    </div>
                  ) : (
                  <button onClick={() => toggleGroup(item.label)} aria-expanded={open} className={`w-full ${linkClass(active && !open)}`}>
                    <span className="flex-shrink-0">{item.icon}</span>
                    <span className="flex-1 text-left">{item.label}</span>
                    <span className={`transition-transform ${open ? "rotate-90" : ""}`}>{ICONS.chevron}</span>
                  </button>
                  )}
                  {open && (
                    <div className="mt-1 ml-4 pl-4 border-l border-gray-800 space-y-1">
                      {item.group.map((child) => (
                        <Link
                          key={child.href}
                          href={child.href}
                          onClick={onClose}
                          {...(child.newTab ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                          className={`block px-3 py-2.5 rounded-lg text-sm font-medium ${
                            isActive(child.href) ? "bg-white/10 text-white" : "text-gray-400 hover:text-white hover:bg-white/5"
                          }`}
                        >
                          {child.label}
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
              );
            }
            return (
              <Link key={item.href} href={item.href} onClick={onClose} className={linkClass(isActive(item.href))}>
                <span className="flex-shrink-0">{item.icon}</span>
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="px-3 py-3 border-t border-gray-800 space-y-1 shrink-0">
          <div className="px-3 pb-2">
            <p className="text-sm text-gray-300 font-medium truncate">{displayName}</p>
            <p className="text-xs text-gray-500 truncate">{phone}</p>
          </div>
          <Link href="/" onClick={onClose} className={linkClass(false)}>
            <svg className="w-5 h-5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M10.5 19.5 3 12m0 0 7.5-7.5M3 12h18" />
            </svg>
            Back to Website
          </Link>
          <button onClick={logout} className={`w-full ${linkClass(false)}`}>
            <svg className="w-5 h-5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
            </svg>
            Logout
          </button>
        </div>
      </aside>
    </div>
  );
}
