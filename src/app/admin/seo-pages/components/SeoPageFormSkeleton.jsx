import "../../admin.css";
import "../../components/datatable.css";

export default function SeoPageFormSkeleton() {
  return (
    <div style={{ maxWidth: 1100, margin: "0 auto", paddingBottom: 60 }}>
      <div
        className="adt-header-card"
        style={{
          marginBottom: 16,
          padding: "10px 18px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          background: "#ffffff",
          border: "1px solid #e2e8f0",
          borderRadius: 8,
          minHeight: 52,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <div className="adt-skeleton" style={{ width: 74, height: 32 }} />
          <div>
            <div className="adt-skeleton" style={{ width: 260, height: 16, marginBottom: 6 }} />
            <div className="adt-skeleton" style={{ width: 180, height: 12 }} />
          </div>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <div className="adt-skeleton" style={{ width: 88, height: 32 }} />
          <div className="adt-skeleton" style={{ width: 88, height: 32 }} />
          <div className="adt-skeleton" style={{ width: 84, height: 32 }} />
          <div className="adt-skeleton" style={{ width: 102, height: 32 }} />
        </div>
      </div>

      <div
        style={{
          display: "flex",
          gap: 8,
          background: "#ffffff",
          padding: "8px 12px",
          borderRadius: "8px 8px 0 0",
          border: "1px solid #e5e7eb",
          borderBottom: "none",
        }}
      >
        {Array.from({ length: 6 }).map((_, idx) => (
          <div key={idx} className="adt-skeleton" style={{ width: 135, height: 34 }} />
        ))}
      </div>

      <div
        className="adt-content-card"
        style={{
          borderRadius: "0 0 8px 8px",
          borderTop: "1px solid #e5e7eb",
          padding: 24,
          display: "grid",
          gap: 20,
        }}
      >
        <div className="adt-skeleton" style={{ width: 240, height: 20 }} />
        {Array.from({ length: 5 }).map((_, idx) => (
          <div key={idx}>
            <div className="adt-skeleton" style={{ width: 150, height: 14, marginBottom: 8 }} />
            <div
              className="adt-skeleton"
              style={{ width: "100%", height: idx === 2 ? 84 : 40 }}
            />
          </div>
        ))}
      </div>
    </div>
  );
}
