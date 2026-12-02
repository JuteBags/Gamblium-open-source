// Puts the Gamblium icon into both programs. If the Windows resource compiler
// is not installed the build still succeeds, just without the icon.
fn main() {
    let icon = std::path::Path::new("../../branding/gamblium.ico");
    println!("cargo:rerun-if-changed={}", icon.display());
    if std::env::var_os("CARGO_CFG_WINDOWS").is_none() || !icon.is_file() {
        return;
    }
    let mut res = winresource::WindowsResource::new();
    res.set_icon(&icon.to_string_lossy());
    res.set("ProductName", "Gamblium");
    res.set("FileDescription", "Gamblium");
    // Windows' own controls in their current look (version 6): the question a link asks
    // (gamblium-app.exe --link) is a task dialog, which exists only there.
    res.set_manifest(
        r#"<assembly xmlns="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0">
  <dependency>
    <dependentAssembly>
      <assemblyIdentity type="win32" name="Microsoft.Windows.Common-Controls" version="6.0.0.0" processorArchitecture="*" publicKeyToken="6595b64144ccf1df" language="*"/>
    </dependentAssembly>
  </dependency>
</assembly>"#,
    );
    if let Err(e) = res.compile() {
        println!("cargo:warning=no icon embedded: {e}");
    }
}
