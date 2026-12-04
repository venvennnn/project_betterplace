import AppShell from "@/components/AppShell";
import { ALL_NUMERIC_FEATURES } from "@/engine/fit";
import { SCORING_SPECS } from "@/engine/scoring";
import { DEFAULT_REGION } from "@/regions";

export default function MethodologyPage() {
  return (
    <AppShell>
      <div style={{ maxWidth: 960, margin: "0 auto", padding: "40px 20px 80px" }}>
        <p className="label-xs">Methodology · {DEFAULT_REGION.name}</p>
        <h1 style={{ fontSize: 36, marginTop: 8, marginBottom: 16 }}>
          Transparent scoring and open data sources
        </h1>
        <p style={{ fontSize: 17, marginBottom: 28 }}>
          BetterPlace never invents numbers. Every metric is traced to a public dataset or
          a deterministic engine function. Missing values remain null and are omitted from
          weighted averages.
        </p>

        <section className="card" style={{ marginBottom: 24 }}>
          <h2 style={{ fontSize: 22, marginBottom: 10 }}>Composite Fit formula</h2>
          <p style={{ marginBottom: 10 }}>
            For any neighbourhood cell <code>a</code> and preference weights{" "}
            <code>w</code>:
          </p>
          <p
            style={{
              fontFamily: "monospace",
              fontSize: 14,
              background: "var(--surface-soft)",
              padding: 12,
              borderRadius: 8,
            }}
          >
            Fit(u, a) = sum(w_i * s&apos;_i) / sum(w_i) over non-null sub-scores, where
            s&apos;_i = 100 * (s_i / 100)^0.85
          </p>
          <p style={{ marginTop: 10, fontSize: 14 }}>
            If every weighted sub-score is null, Fit returns null and the cell is shown as
            Data unavailable. Hard limits either exclude the cell or apply a stated
            penalty.
          </p>
        </section>

        <section className="card" style={{ marginBottom: 24 }}>
          <h2 style={{ fontSize: 22, marginBottom: 12 }}>
            Feature scoring functions (0–100)
          </h2>
          <table className="data-table">
            <thead>
              <tr>
                <th>Feature</th>
                <th>Direction</th>
                <th>Formula</th>
                <th>Parameters</th>
              </tr>
            </thead>
            <tbody>
              {ALL_NUMERIC_FEATURES.map((key) => {
                const spec = SCORING_SPECS[key];
                const paramText = Object.entries(spec.parameters)
                  .map(([k, v]) => `${k}=${v}`)
                  .join(", ");
                return (
                  <tr key={key}>
                    <td>
                      <strong>{spec.label}</strong>
                      <div className="label-xs">{key}</div>
                    </td>
                    <td>
                      {spec.direction === "higher_better"
                        ? "Higher is better"
                        : "Lower is better"}
                    </td>
                    <td>
                      <code>{spec.formulaDescription}</code>
                    </td>
                    <td>
                      <code>{paramText}</code>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>

        <section className="card">
          <h2 style={{ fontSize: 22, marginBottom: 10 }}>Data sources and grains</h2>
          <table className="data-table">
            <thead>
              <tr>
                <th>Feed</th>
                <th>Source</th>
                <th>Grain</th>
                <th>Missing policy</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Amenities, transit, street network</td>
                <td>OpenStreetMap</td>
                <td>point → cell (H3 res 8)</td>
                <td>Missing tags remain null</td>
              </tr>
              <tr>
                <td>Air temperature &amp; PM2.5</td>
                <td>Open-Meteo ERA5-Land / CAMS</td>
                <td>~9 km / ~10 km grid</td>
                <td>Null when unavailable</td>
              </tr>
              <tr>
                <td>Population &amp; age 65+</td>
                <td>WorldPop GeoTIFF (optional)</td>
                <td>raster → H3 cell</td>
                <td>Never derived from guessed rates</td>
              </tr>
              <tr>
                <td>Street barriers &amp; verifications</td>
                <td>Resident reports (Beta(2,1) prior)</td>
                <td>Point snapped to edge</td>
                <td>Only reviewed reports affect routing</td>
              </tr>
            </tbody>
          </table>
        </section>
      </div>
    </AppShell>
  );
}
