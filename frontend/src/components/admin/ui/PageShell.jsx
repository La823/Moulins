import { Inter } from "next/font/google";

// The redesigned admin pages (Cheques, Orders, …): Inter, whose digits line
// up, at a slightly larger base size than the rest of the panel, on
// cheque-paper ivory (the panel's padding is taken back so the colour fills
// the whole page). Used from each page's layout.jsx.
const inter = Inter({ subsets: ["latin"], display: "swap" });

export default function PageShell({ children }) {
  return (
    <div className={`${inter.className} cheque-ui -m-3 sm:-m-6 p-3 sm:p-6 min-h-[calc(100vh-3.5rem)] bg-paper text-[14px] text-gray-800 antialiased`}>
      {children}
    </div>
  );
}
