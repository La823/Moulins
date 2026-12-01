import { Inter } from "next/font/google";

// The cheque pages (Cheques, Cheque Register) are figure-heavy tables and
// forms, so they use Inter, whose digits line up, at a slightly larger base
// size than the rest of the panel — on cheque-paper ivory (the panel's
// padding is taken back so the colour fills the whole page).
const inter = Inter({ subsets: ["latin"], display: "swap" });

export default function ChequeShell({ children }) {
  return (
    <div className={`${inter.className} cheque-ui -m-3 sm:-m-6 p-3 sm:p-6 min-h-[calc(100vh-3.5rem)] bg-paper text-[14px] text-gray-800 antialiased`}>
      {children}
    </div>
  );
}
