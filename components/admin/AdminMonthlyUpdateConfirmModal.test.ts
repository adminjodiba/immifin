import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AdminMonthlyUpdateConfirmModal } from "@/components/admin/AdminMonthlyUpdateConfirmModal";

(globalThis as typeof globalThis & { React: typeof React }).React = React;

const modalSource = readFileSync("components/admin/AdminMonthlyUpdateConfirmModal.tsx", "utf8");
const individualSource = readFileSync("components/admin/AdminNotifyIndividualUser.tsx", "utf8");
const legacyIndividualSource = readFileSync(
  "components/admin/AdminSendMonthlyImmigrationUpdateForm.tsx",
  "utf8",
);

describe("IMM-VB-UI-001 AdminMonthlyUpdateConfirmModal (individual and bulk)", () => {
  it("renders individual confirmation modal centered in viewport with required fields and warning", () => {
    const html = renderToStaticMarkup(
      createElement(AdminMonthlyUpdateConfirmModal, {
        isOpen: true,
        bulletinMonthLabel: "December 2026",
        recipientEmail: "tester@example.com",
        notificationTypeLabel: "Individual Monthly Immigration Update",
        totalRecipients: 1,
        confirmLabel: "Send Update",
        isSubmitting: false,
        onCancel: () => {},
        onConfirm: () => {},
      }),
    );

    assert.match(html, /fixed inset-0 z-\[80\] flex items-center justify-center p-4/);
    assert.match(html, /max-h-\[calc\(100vh-2rem\)\]/);
    assert.match(html, /overflow-y-auto/);
    assert.match(html, /role="dialog"/);
    assert.match(html, /aria-modal="true"/);
    assert.match(html, /Send Monthly Immigration Update\?/);
    assert.match(html, /tester@example\.com/);
    assert.match(html, /December 2026/);
    assert.match(html, /Individual Monthly Immigration Update/);
    assert.match(html, /Total recipients/);
    assert.match(html, />1</);
    assert.match(html, /This action will send a real email and cannot be undone\./);
    assert.match(html, />Cancel</);
    assert.match(html, />Send Update</);
  });

  it("renders nothing when closed", () => {
    const html = renderToStaticMarkup(
      createElement(AdminMonthlyUpdateConfirmModal, {
        isOpen: false,
        bulletinMonthLabel: "December 2026",
        recipientEmail: "tester@example.com",
        totalRecipients: 1,
        isSubmitting: false,
        onCancel: () => {},
        onConfirm: () => {},
      }),
    );
    assert.equal(html, "");
  });

  it("disables controls and shows Sending state while submitting", () => {
    const html = renderToStaticMarkup(
      createElement(AdminMonthlyUpdateConfirmModal, {
        isOpen: true,
        bulletinMonthLabel: "December 2026",
        recipientEmail: "tester@example.com",
        totalRecipients: 1,
        isSubmitting: true,
        onCancel: () => {},
        onConfirm: () => {},
      }),
    );

    assert.match(html, /Sending…/);
    assert.equal((html.match(/disabled=""/g) ?? []).length, 3);
  });

  it("preserves existing bulk confirmation modal behavior with separate Actual Pro, Actual Power, and Internal Test counts", () => {
    const html = renderToStaticMarkup(
      createElement(AdminMonthlyUpdateConfirmModal, {
        isOpen: true,
        bulletinMonthLabel: "December 2026",
        totalRecipients: 4,
        proCount: 2,
        powerCount: 1,
        internalTestCount: 1,
        campaignStatus: "Ready to Send",
        isSubmitting: false,
        onCancel: () => {},
        onConfirm: () => {},
      }),
    );

    assert.match(html, /Send Monthly Immigration Updates\?/);
    assert.match(html, /Total eligible recipients/);
    assert.match(html, />Actual Pro</);
    assert.match(html, />Actual Power</);
    assert.match(html, />Internal Test</);
    assert.match(html, /Ready to Send/);
    assert.match(html, /This action will send real emails and cannot be undone\./);
    assert.match(html, />Send Updates</);
  });

  it("replaces native window.confirm with AdminMonthlyUpdateConfirmModal and duplicate-click guards", () => {
    for (const src of [individualSource, legacyIndividualSource]) {
      assert.doesNotMatch(src, /window\.confirm/);
      assert.match(src, /AdminMonthlyUpdateConfirmModal/);
      assert.match(src, /sendInFlightRef/);
      assert.match(src, /handleRequestSend/);
      assert.match(src, /handleConfirmedSend/);
      assert.match(src, /postAction\("preview"\)/);
    }

    assert.match(modalSource, /Escape/);
    assert.match(modalSource, /document\.body\.style\.overflow = "hidden"/);
    assert.match(modalSource, /previouslyFocused\?\.focus\?\.\(\)/);
  });
});
