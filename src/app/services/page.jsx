import Image from "next/image";
import Link from "next/link";
import { ArrowRight, ArrowUpRight, Eye } from "lucide-react";
import { SERVICES } from "@/lib/content";
import styles from "./services.module.css";

const SERVICE_IMAGES = {
  cataract: "1.png",
  "cornea-refractive": "5.png",
  "computer-vision-syndrome": "6.png",
  "dry-eyes": "10.png",
  "contact-lens": "7.png",
  myopia: "9.png",
  "pediatric-eye": "3.png",
  orthoptics: "8.png",
  vitreoretinal: "4.png",
  glaucoma: "2.png",
};

export const metadata = {
  title: "Eye Care Services",
  description: "Cataract, cornea and refractive, retina, glaucoma, myopia, pediatric, dry eye and contact lens services at Oracle Eye Hospital, Moradabad.",
};

export default function Services() {
  return (
    <div className={styles.servicesPage}>
      <section className={styles.hero}>
        <div className={styles.heroInner}>
          <nav aria-label="Breadcrumb" className={styles.breadcrumb}>
            <Link href="/">Home</Link>
            <span aria-hidden="true">/</span>
            <span aria-current="page">Services</span>
          </nav>

          <div className={styles.heroContent}>
            <div className={styles.heroCopy}>
              <span className={styles.eyebrow}>Complete eye care</span>
              <h1>Care for your eyes, at every stage.</h1>
              <p>
                From everyday vision concerns to advanced treatment, explore
                the specialist eye-care services available at Oracle Eye
                Hospital.
              </p>
              <div className={styles.heroActions}>
                <Link href="/appointment" className={styles.primaryButton}>
                  Book an appointment <ArrowRight aria-hidden="true" size={18} />
                </Link>
                <a href="#services" className={styles.textButton}>
                  Explore services <ArrowRight aria-hidden="true" size={17} />
                </a>
              </div>
            </div>

            <aside className={styles.heroNote} aria-label="Our eye-care services">
              <span className={styles.heroIcon}><Eye aria-hidden="true" size={24} /></span>
              <p className={styles.heroNoteLabel}>One place for</p>
              <p className={styles.heroNoteTitle}>complete eye care</p>
              <span className={styles.heroNoteRule} />
              <p className={styles.heroNoteText}>
                Explore care for children, adults and every stage of life.
              </p>
              <span className={styles.heroNoteCount}>10 <span>specialist services</span></span>
            </aside>
          </div>
        </div>
      </section>

      <section className={styles.servicesSection} id="services">
        <div className={styles.sectionHeading}>
          <div>
            <span className={styles.sectionEyebrow}>Find the right care</span>
            <h2>Our eye-care services</h2>
            <p>Learn about each specialty and the care it offers.</p>
          </div>
          <span className={styles.serviceCount}>01 — {String(SERVICES.length).padStart(2, "0")}</span>
        </div>

        <div className={styles.serviceGrid}>
          {SERVICES.map((service, index) => (
            <Link
              key={service.slug}
              href={`/services/${service.slug}`}
              className={styles.serviceCard}
            >
              <div className={styles.serviceImage}>
                <Image
                  src={`/Assets/img/services/${SERVICE_IMAGES[service.slug]}`}
                  alt=""
                  fill
                  sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
                />
                <span className={styles.serviceNumber}>
                  {String(index + 1).padStart(2, "0")}
                </span>
              </div>
              <div className={styles.serviceDetails}>
                <h3>{service.title}</h3>
                <p>{service.short}</p>
                <span className={styles.serviceLink}>
                  Explore service <ArrowUpRight aria-hidden="true" size={17} />
                </span>
              </div>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
