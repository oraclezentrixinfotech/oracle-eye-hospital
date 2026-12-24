import Link from "next/link";
import { ArrowLeft, ArrowRight } from "lucide-react";
import styles from "./not-found.module.css";

export default function NotFound() {
  return (
    <div className={styles.notFound}>
      <div className={styles.content}>
        <span className={styles.eyebrow}>Oracle Eye Hospital</span>
        <p className={styles.errorCode} aria-hidden="true">404</p>
        <h1>This page isn't in sight.</h1>
        <p className={styles.message}>
          The address may have changed, or the page may no longer be available.
          Let’s help you find your way back to eye care.
        </p>
        <div className={styles.actions}>
          <Link href="/" className={styles.homeLink}>
            <ArrowLeft aria-hidden="true" size={17} />
            Back to home
          </Link>
          <Link href="/services" className={styles.servicesLink}>
            Browse our services
            <ArrowRight aria-hidden="true" size={17} />
          </Link>
        </div>
      </div>
    </div>
  );
}
