import "../admin.css";
import "../components/datatable.css";

export default function SeoPagesListLoading() {
  return (
    <>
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
        <div>
          <div className="adt-skeleton" style={{ width: 160, height: 18, marginBottom: 6 }} />
          <div className="adt-skeleton" style={{ width: 280, height: 12 }} />
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <div className="adt-skeleton" style={{ width: 105, height: 32 }} />
          <div className="adt-skeleton" style={{ width: 125, height: 32 }} />
          <div className="adt-skeleton" style={{ width: 105, height: 32 }} />
          <div className="adt-skeleton" style={{ width: 125, height: 32 }} />
        </div>
      </div>

      <div className="adt-content-card" style={{ padding: 20 }}>
        <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 16 }}>
          <div className="adt-skeleton" style={{ width: 140, height: 28 }} />
          <div className="adt-skeleton" style={{ width: 210, height: 28 }} />
        </div>
        <div style={{ display: "grid", gap: 12 }}>
          {Array.from({ length: 8 }).map((_, i) => (
            <div
              key={i}
              style={{
                display: "grid",
                gridTemplateColumns: "48px 48px 1.6fr 1fr 90px 90px 110px",
                gap: 14,
                alignItems: "center",
                padding: "8px 0",
                borderBottom: "1px solid #f1f5f9",
              }}
            >
              <div className="adt-skeleton" style={{ width: 28, height: 14 }} />
              <div className="adt-skeleton" style={{ width: 48, height: 36 }} />
              <div className="adt-skeleton" style={{ width: "85%", height: 16 }} />
              <div className="adt-skeleton" style={{ width: "75%", height: 14 }} />
              <div className="adt-skeleton" style={{ width: 76, height: 22, borderRadius: 999 }} />
              <div className="adt-skeleton" style={{ width: 74, height: 14 }} />
              <div className="adt-skeleton" style={{ width: 92, height: 26 }} />
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
