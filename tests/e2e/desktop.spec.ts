import { test, expect, type Page } from "@playwright/test";

const account = { bankName: "Migration Bank", kontoNumber: "E2E-001", startDatum: "2025-01-01", endDatum: "2025-12-31", zinssatz: 4, nominal: 10000, dayCountConvention: "actual" };

test("effective rate falls back, persists edits and resets to the nominal rate", async ({ page }) => {
  await launch(page);
  const input = page.getByRole("spinbutton", { name: "Effektivzinssatz für Migration Bank E2E-001" });
  await expect(input).toHaveValue("4,00");
  const savedRate = () => page.evaluate(() => {
    const files = JSON.parse(localStorage.getItem("__files") || "{}");
    return JSON.parse(files["konten.json"] || "[]")[0]?.effektivzinssatz;
  });
  await expect.poll(savedRate).toBeNull();
  await input.fill("2,75");
  await input.blur();
  await expect.poll(savedRate).toBe(2.75);
  await page.reload();
  await expect(input).toHaveValue("2,75");
  await input.fill("");
  await input.blur();
  await expect.poll(savedRate).toBeNull();
  await expect(input).toHaveValue("4,00");
  await page.reload();
  await expect(input).toHaveValue("4,00");
});
async function launch(page: Page, options: { empty?: boolean; corrupt?: boolean; update?: string; future?: boolean } = {}) {
  await page.addInitScript(({ account, options }) => {
    const initial = { "konten.json": JSON.stringify(options.empty ? [] : [{ ...account, endDatum: options.future ? "2099-12-31" : account.endDatum }]), "prognose.json": "null", "history-groups.json": JSON.stringify([{ name: "Testgruppe", banks: ["Migration Bank"] }]) };
    const files = () => JSON.parse(localStorage.getItem("__files") || JSON.stringify(initial));
    const calls = () => JSON.parse(localStorage.getItem("__calls") || "[]");
    (window as any).isTauri = true;
    let nextCallback = 0;
    let maximized = false;
    const callbacks: Record<number, (event: any) => void> = {};
    (window as any).__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} };
    (window as any).__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: "main" } },
      transformCallback: (callback: (event: any) => void) => {
        const id = ++nextCallback;
        callbacks[id] = callback;
        return id;
      },
      invoke: async (command: string, args: any = {}) => {
        const log = calls(); log.push({ command, args }); localStorage.setItem("__calls", JSON.stringify(log));
        switch (command) {
          case "plugin:event|listen": return args.handler;
          case "plugin:event|unlisten": delete callbacks[args.eventId]; return;
          case "plugin:window|is_maximized": return maximized;
          case "plugin:window|toggle_maximize":
            maximized = !maximized;
            Object.values(callbacks).forEach(callback => callback({ payload: { width: 1600, height: 800 } }));
            return;
          case "plugin:window|start_dragging":
          case "plugin:window|minimize":
          case "plugin:window|close": return;
          case "read_document":
            if (options.corrupt && args.name === "konten.json") throw new Error("Invalid saved JSON");
            return files()[args.name];
          case "write_document": {
            const current = files(); current[args.name] = args.content;
            localStorage.setItem("__files", JSON.stringify(current)); return;
          }
          case "distribution_info": return { store: true, version: "1.2.4", updaterConfigured: false, market: "AT" };
          case "update_metadata": return { Product: { DisplaySkuAvailabilities: [{ Sku: { Properties: { Packages: [{ PackageFullName: `Wideve.U.BBGZinsrechner_${options.update || "1.2.4.0"}_x64__svv3hhfbxqbc8` }] } } }] } };
          case "open_store": return;
          case "save_export": {
            if ((window as any).__cancelExport) return { saved: false };
            const exports = (window as any).__exports ||= {};
            exports[args.name] = args.bytes;
            return { saved: true, path: args.name };
          }
          case "create_print_window": (window as any).__printHtml = args.html; return "print-1";
          case "open_external": return;
          default: throw new Error("Unexpected native command: " + command);
        }
      },
    };
  }, { account, options });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Prognose öffnen" })).toBeVisible();
  if (!options.empty && !options.corrupt) await expect(page.getByText("E2E-001", { exact: true })).toBeVisible();
}
async function history(page: Page) {
  await page.getByRole("button", { name: "Chronologische Historie aller Banken öffnen" }).click();
  await page.getByText("Vorschau anzeigen", { exact: true }).click();
  return page.getByRole("dialog");
}
test("window controls and header drag use the native window API", async ({ page }) => {
  await launch(page);
  const controls = page.getByRole("group", { name: "Fenstersteuerung" });
  const commands = () => page.evaluate(() => JSON.parse(localStorage.getItem("__calls") || "[]").map((call: any) => call.command));
  await controls.getByRole("button", { name: "Fenster maximieren" }).click();
  await expect(controls.getByRole("button", { name: "Fenster wiederherstellen" })).toBeVisible();
  await controls.getByRole("button", { name: "Fenster wiederherstellen" }).click();
  await expect(controls.getByRole("button", { name: "Fenster maximieren" })).toBeVisible();
  await controls.getByRole("button", { name: "Fenster minimieren" }).click();
  await controls.getByRole("button", { name: "Fenster schließen" }).click();
  const beforeDrag = await commands();
  expect(beforeDrag.filter((command: string) => command === "plugin:window|start_dragging")).toHaveLength(0);
  await page.locator(".app-header-title").click();
  await expect.poll(commands).toContain("plugin:window|start_dragging");
  expect(await commands()).toEqual(expect.arrayContaining([
    "plugin:window|toggle_maximize", "plugin:window|minimize", "plugin:window|close",
  ]));
});

test("header actions and window controls fit at the minimum window width", async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 600 });
  await launch(page, { update: "99.0.0.0" });
  const buttons = [
    page.getByRole("button", { name: "Prognose öffnen" }),
    page.getByRole("button", { name: "Aktualisieren" }),
    page.getByRole("button", { name: "Chronologische Historie aller Banken öffnen" }),
    page.getByRole("button", { name: "Fenster minimieren" }),
    page.getByRole("button", { name: "Fenster maximieren" }),
    page.getByRole("button", { name: "Fenster schließen" }),
  ];
  for (const button of buttons) {
    await expect(button).toBeVisible();
    const box = await button.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(800);
    const centerHasButton = await button.evaluate((element) => {
      const box = element.getBoundingClientRect();
      return element.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
    });
    expect(centerHasButton).toBe(true);
  }
});

test("account row hover keeps its highlight without React hover updates", async ({ page }) => {
  await launch(page, { future: true });
  const row = page.locator(".table .ant-table-tbody tr.ant-table-row").first();
  const cell = row.locator("td").first();
  await page.mouse.move(0, 0);
  const before = await cell.evaluate(element => getComputedStyle(element).backgroundColor);
  await cell.hover();
  await expect.poll(() => cell.evaluate(element => getComputedStyle(element).backgroundColor)).not.toBe(before);
  await expect(row.locator(".ant-table-cell-row-hover")).toHaveCount(0);
});

test("expired account warning remains visible on hover", async ({ page }) => {
  await launch(page);
  const row = page.locator(".table .ant-table-tbody tr.row-warning").first();
  const cell = row.locator("td").first();
  await page.mouse.move(0, 0);
  const warning = await cell.evaluate(element => getComputedStyle(element).backgroundColor);
  await cell.hover();
  await expect.poll(() => cell.evaluate(element => getComputedStyle(element).backgroundColor)).toBe(warning);
});

test("accounts retain the baseline interest result, support editing and persist after reload", async ({ page }) => {
  await launch(page);
  await expect(page.locator(".stat-card").filter({ hasText: "Gesamtzinsen (€)" })).toContainText("400.00");
  const paid = page.getByRole("spinbutton", { name: "Bezahlte Zinsen für Migration Bank E2E-001" });
  await paid.fill("50"); await paid.press("Tab");
  await expect.poll(() => page.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem("__files") || "{}")["konten.json"])[0].verbuchteRueckstellung)).toBe(50);
  await page.reload();
  await expect(paid).toHaveValue("50");
  await expect(page.getByText("E2E-001", { exact: true })).toBeVisible();
});
test("adding, validating and deleting an account survives reload", async ({ page }) => {
  await launch(page, { empty: true });
  await page.getByRole("button", { name: "Konto hinzufügen" }).click();
  await expect(page.getByText("Bitte geben Sie den Banknamen ein.")).toBeVisible();
  // The button just clicked sits where the date-range calendar opens. A stationary
  // pointer over a calendar day previews that day into the End input, so park it first.
  await page.mouse.move(0, 0);
  await page.getByRole("textbox", { name: "Bankname", exact: true }).fill("Neue Bank");
  await page.getByRole("textbox", { name: "Kontonummer", exact: true }).fill("NEW-002");
  const form = page.getByRole("complementary");
  await form.getByPlaceholder("Startdatum").fill("01.01.2025");
  await form.getByPlaceholder("Startdatum").press("Enter");
  await form.getByPlaceholder("Enddatum").fill("31.12.2025");
  await form.getByPlaceholder("Enddatum").press("Enter");
  await expect(form.getByPlaceholder("Startdatum")).toHaveValue("01.01.2025");
  await expect(form.getByPlaceholder("Enddatum")).toHaveValue("31.12.2025");
  await page.getByRole("spinbutton", { name: "Zinssatz in Prozent" }).fill("4");
  await page.getByRole("spinbutton", { name: "Nominalbetrag in Euro" }).fill("10000");
  await page.getByRole("button", { name: "Konto hinzufügen" }).click();
  await expect(page.getByText("NEW-002", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText("NEW-002", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Konto löschen", exact: true }).click();
  await page.getByRole("button", { name: "Ja", exact: true }).click();
  await expect(page.getByText("NEW-002", { exact: true })).toHaveCount(0);
  await page.reload();
  await expect(page.getByText("NEW-002", { exact: true })).toHaveCount(0);
});
test("forecast state, history groups and chart survive desktop integration", async ({ page }) => {
  await launch(page);
  await page.getByRole("button", { name: "Prognose öffnen" }).click();
  await expect(page.getByText("Jahreswerte aus den Konten", { exact: true })).toBeVisible();
  await page.getByText("10 Jahre", { exact: true }).click();
  await expect.poll(() => page.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem("__files") || "{}")["prognose.json"]).horizonYears)).toBe(10);
  await page.reload();
  await page.getByRole("button", { name: "Prognose öffnen" }).click();
  await expect(page.getByText("Jahreswerte aus den Konten", { exact: true })).toBeVisible();
  await expect(page.locator(".ant-segmented-item-selected")).toContainText("10 Jahre");
  const modal = await history(page);
  await expect(modal.getByText("Testgruppe", { exact: true }).first()).toBeVisible();
  await modal.getByRole("switch").click();
  await expect(modal.locator("canvas")).toBeVisible();
});
test("PDF and spreadsheet exports contain report data; cancel does not claim success", async ({ page }) => {
  await launch(page); const modal = await history(page);
  await modal.getByRole("button", { name: /Als PDF/ }).click();
  await expect.poll(() => page.evaluate(() => String.fromCharCode(...((window as any).__exports?.["Veranlagungshistorie.pdf"] || []).slice(0, 5)))).toBe("%PDF-");
  const pdfText = await page.evaluate(() => String.fromCharCode(...(window as any).__exports["Veranlagungshistorie.pdf"]));
  expect(pdfText).toContain("Migration Bank"); expect(pdfText).toContain("Testgruppe");
  await modal.getByRole("button", { name: /Als Excel/ }).click();
  await expect.poll(() => page.evaluate(() => new TextDecoder().decode(new Uint8Array((window as any).__exports?.["Veranlagungshistorie.xls"] || [])))).toContain("Migration Bank");
  await page.evaluate(() => { (window as any).__cancelExport = true; (window as any).__exports = {}; });
  await modal.getByRole("button", { name: /Als PDF/ }).click();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("__calls") || "[]").filter((c: any) => c.command === "save_export").length)).toBe(3);
  expect(await page.evaluate(() => Object.keys((window as any).__exports))).toEqual([]);
});
test("light, dark and system themes retain selection after reload", async ({ page }) => {
  await launch(page);
  await page.getByRole("button", { name: "Dunkles Theme", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.reload(); await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.getByRole("button", { name: "Helles Theme", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.emulateMedia({ colorScheme: "dark" });
  await page.getByRole("button", { name: "System Theme", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
});
test("printing sends a complete report and the layout responds to resize", async ({ page }) => {
  await launch(page);
  await page.locator(".quarter-range input").nth(0).pressSequentially("01.01.2025");
  await page.locator(".quarter-range input").nth(0).press("Enter");
  await page.locator(".quarter-range input").nth(1).pressSequentially("31.03.2025");
  await page.locator(".quarter-range input").nth(1).press("Enter");
  await expect(page.getByRole("button", { name: "Anlagenübersicht für den gewählten Quartalszeitraum drucken" })).toBeEnabled();
  await page.getByRole("button", { name: "Anlagenübersicht für den gewählten Quartalszeitraum drucken" }).click();
  await expect.poll(() => page.evaluate(() => (window as any).__printHtml || "")).toContain("Migration Bank");
  await page.setViewportSize({ width: 1050, height: 750 });
  await expect(page.getByText("E2E-001", { exact: true })).toBeVisible();
  await page.screenshot({ path: ".jait/shots/tauri-ui.png" });
});
test("Store availability uses the published catalog and routes to Store updates", async ({ page }) => {
  await launch(page, { update: "1.2.5.0" });
  await page.getByRole("button", { name: "Aktualisieren", exact: true }).click();
  await expect.poll(() => page.evaluate(() => localStorage.getItem("__calls"))).toContain("open_store");
});
test("an unpublished Store update stays hidden", async ({ page }) => {
  await launch(page);
  await expect(page.getByRole("button", { name: "Aktualisieren", exact: true })).toHaveCount(0);
});
test("load errors are visible and do not overwrite saved accounts", async ({ page }) => {
  await launch(page, { corrupt: true });
  await expect(page.locator(".ant-alert")).toContainText("Die Kontodaten konnten nicht geladen werden.");
  const saves = await page.evaluate(() => JSON.parse(localStorage.getItem("__calls") || "[]").filter((c: any) => c.command === "write_document" && c.args.name === "konten.json"));
  expect(saves).toEqual([]);
});


test("forecast tables keep their rows visible and scroll into view at different window sizes", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2025-06-01T12:00:00Z"));
  await launch(page);
  await page.getByRole("button", { name: "Prognose öffnen" }).click();
  const cards = page.locator(".forecast-card");
  await expect(cards).toHaveCount(4);
  for (const viewport of [{ width: 1600, height: 1000 }, { width: 1280, height: 720 }, { width: 1024, height: 600 }]) {
    await page.setViewportSize(viewport);
    for (const horizon of [3, 10]) {
      await page.getByText(`${horizon} Jahre`, { exact: true }).click();
      for (const card of await cards.all()) {
        const row = card.locator(".ant-table-tbody > tr:not(.ant-table-measure-row)").first();
        await row.scrollIntoViewIfNeeded();
        // Visibility alone does not detect rows clipped by an overflow:hidden ancestor.
        await expect(row).toBeInViewport();
        await expect.poll(async () => {
          const rowBox = await row.boundingBox();
          const bodyBox = await card.locator(".ant-card-body").boundingBox();
          return !!rowBox && !!bodyBox && rowBox.y >= bodyBox.y && rowBox.y + rowBox.height <= bodyBox.y + bodyBox.height + 1;
        }).toBe(true);
      }
    }
  }
});

test("Veranlagungen A4 preview follows the theme and keeps its landscape proportions", async ({ page }) => {
  await launch(page, { future: true });
  await page.getByRole("button", { name: "Veranlagungen öffnen" }).click();
  await expect(page.getByRole("button", { name: "A4 quer" })).toHaveCount(0);
  const sheet = page.locator(".investments-sheet");
  const table = sheet.locator(".ant-table");
  await expect(table).toContainText("Migration Bank");
  const sheetWidth = await sheet.evaluate(element => parseFloat(getComputedStyle(element).width));
  const sheetHeight = await sheet.evaluate(element => parseFloat(getComputedStyle(element).height));
  expect(sheetWidth).toBeCloseTo(297 * 96 / 25.4, 1);
  expect(sheetHeight).toBeCloseTo(210 * 96 / 25.4, 1);

  await page.getByRole("button", { name: "Helles Theme", exact: true }).click();
  await expect(table).toHaveCSS("background-color", "rgb(255, 255, 255)");
  const lightText = await sheet.evaluate(element => getComputedStyle(element).color);
  await page.getByRole("button", { name: "Dunkles Theme", exact: true }).click();
  await expect(sheet).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(sheet).toHaveCSS("box-shadow", "none");
  await expect(table).toHaveCSS("background-color", "rgb(20, 20, 20)");
  await expect(sheet).not.toHaveCSS("color", lightText);
  await page.getByRole("button", { name: "Vollbild", exact: true }).click();
  const box = await sheet.boundingBox();
  expect(box!.width / box!.height).toBeCloseTo(297 / 210, 3);
});
