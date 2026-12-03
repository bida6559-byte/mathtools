/** Full-screen church logo with animated dots. Styles live in index.html. */
export default function SplashScreen() {
  return (
    <div className="gpm-splash" role="status" aria-label="Loading">
      <div className="gpm-splash__logo">
        <img src="/logo.jpg" alt="GPM" />
      </div>
      <div className="gpm-splash__dots" aria-hidden="true">
        <span />
        <span />
        <span />
      </div>
    </div>
  );
}
