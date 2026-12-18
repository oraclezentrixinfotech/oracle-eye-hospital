import AdminLayoutClient from "./AdminLayoutClient";

const FAVICON_PATH = "/uploads/logos/c4550579-1574-4a3b-8255-8c0bd6c690ee.png";

export const metadata = {
  title: "Admin Panel | Oracle Eye Hospital",
  robots: { index: false, follow: false },
  icons: {
    icon: FAVICON_PATH,
    shortcut: FAVICON_PATH,
    apple: FAVICON_PATH,
  },
};

export default function AdminLayout({ children }) {
  return <AdminLayoutClient>{children}</AdminLayoutClient>;
}
