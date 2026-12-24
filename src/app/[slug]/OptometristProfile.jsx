import Image from "next/image";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { PageHeader } from "@/components/ui";
import styles from "./optometrist-profile.module.css";

export default function OptometristProfile({ optometrist }) {
  return (
    <>
      <PageHeader
        title={optometrist.name}
        intro={optometrist.qualification}
        crumbs={[
          { label: "Optometrist Team", href: "/optometrist-team" },
          { label: optometrist.name },
        ]}
      />
      <section className={styles.profileSection}>
        <div className={styles.profileCard}>
          <div className={styles.profilePhoto}>
            <Image
              src={optometrist.photo}
              alt={optometrist.name}
              fill
              sizes="(max-width: 700px) 100vw, 360px"
              priority
            />
          </div>
          <div className={styles.profileContent}>
            <span className={styles.eyebrow}>Optometry Team</span>
            <h2>Need an appointment?</h2>
            <p className={styles.description}>
              For information about our eye-care services or to arrange a visit,
              please get in touch with the hospital team.
            </p>
            <div className={styles.actions}>
              <Link href="/appointment" className={styles.primaryLink}>
                Book an appointment <ArrowRight aria-hidden="true" size={17} />
              </Link>
              <Link href="/optometrist-team" className={styles.teamLink}>
                Meet the team
              </Link>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
