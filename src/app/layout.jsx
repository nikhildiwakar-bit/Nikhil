import '@fontsource/anton/400.css';
import '@fontsource/special-gothic/400.css';
import '@fontsource/special-gothic-condensed-one/400.css';
import '@fontsource/special-gothic-expanded-one/400.css';
import './globals.css';

export const metadata = { title: 'D Company: pick a shoe and it comes with you', description: 'A one-page 3D shop for thirteen shoes, each named after a bird. Demo shop.' };
export const viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: '#17120f' };
export default function Layout({ children }) { return <html lang="en"><body>{children}</body></html>; }
