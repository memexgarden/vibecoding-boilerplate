import { describe, expect, it } from "vitest";
import {
  setupLogicTest,
  type LogicTestParams,
} from "../../core/tests/full-application.js";
import { ComponentLibraryLogic } from "./component-library-logic.js";

function setupTest(params: LogicTestParams = {}) {
  return setupLogicTest(
    params,
    () => new ComponentLibraryLogic({ storage: {}, services: {}, api: {} }),
  );
}

describe("ComponentLibraryLogic tests", () => {
  it("should play, pause, and seek the fake audio without changing stored data", async () => {
    const { logic, backend } = await setupTest();
    const before = await backend.db.selectFrom("user").selectAll().execute();
    expect(logic.state.audioPlaying).toBe(false);
    expect(logic.state.audioPositionMs).toBe(0);
    expect(logic.state.liveAudioPaused).toBe(false);
    logic.toggleAudio();
    logic.seekAudio(15000);
    logic.toggleLiveAudio();
    expect(logic.state.audioPlaying).toBe(true);
    expect(logic.state.audioPositionMs).toBe(15000);
    expect(logic.state.liveAudioPaused).toBe(true);
    logic.toggleAudio();
    logic.toggleLiveAudio();
    expect(logic.state.audioPlaying).toBe(false);
    expect(logic.state.liveAudioPaused).toBe(false);
    logic.seekAudio(-1);
    expect(logic.state.audioPositionMs).toBe(0);
    logic.seekAudio(70000);
    expect(logic.state.audioPositionMs).toBe(60000);
    logic.seekAudio(NaN);
    expect(logic.state.audioPositionMs).toBe(60000);
    const first = logic.sampleAudioLevel();
    const second = logic.sampleAudioLevel();
    expect(first).toBeGreaterThan(0);
    expect(second).not.toBe(first);
    expect(await backend.db.selectFrom("user").selectAll().execute()).toEqual(
      before,
    );
  });
  it("should keep the reordered gallery items", async () => {
    const { logic } = await setupTest();
    expect(logic.state.sortableItems).toEqual(["Draft", "Review", "Publish"]);
    logic.reorderItems(["Review", "Publish", "Draft"]);
    expect(logic.state.sortableItems).toEqual(["Review", "Publish", "Draft"]);
  });
  it("should afford choosing the values of the example controls", async () => {
    const { logic } = await setupTest();

    expect(logic.state.filter).toEqual("open");
    expect(logic.state.plan).toEqual("free");
    expect(logic.state.includeArchive).toEqual(true);
    expect(logic.state.channel).toEqual("email");

    logic.chooseFilter("closed");
    logic.choosePlan("team");
    logic.setIncludeArchive(false);
    logic.chooseChannel("push");
    logic.changeSearch("invoice");
    logic.setHistoryOpen(true);
    logic.chooseMenuAction("Duplicate");

    expect(logic.state.filter).toEqual("closed");
    expect(logic.state.plan).toEqual("team");
    expect(logic.state.includeArchive).toEqual(false);
    expect(logic.state.channel).toEqual("push");
    expect(logic.state.search).toEqual("invoice");
    expect(logic.state.historyOpen).toEqual(true);
    expect(logic.state.lastMenuAction).toEqual("Duplicate");
  });

  it("should afford opening and closing the example dialog", async () => {
    const { logic } = await setupTest();

    expect(logic.state.dialogOpen).toEqual(false);

    logic.openDialog();

    expect(logic.state.dialogOpen).toEqual(true);

    logic.closeDialog();

    expect(logic.state.dialogOpen).toEqual(false);
  });

  it("should refuse a form with no name, and clear the error when a name arrives", async () => {
    const { logic } = await setupTest();

    logic.changeName("Independent name");
    logic.changeNote("A note");
    logic.submitForm();

    expect(logic.state.contactNameError).toEqual("Enter a name");
    expect(logic.state.submitted).toEqual(false);

    logic.changeContactName("Ada");

    expect(logic.state.contactNameError).toEqual(null);
    expect(logic.state.name).toEqual("Independent name");

    logic.submitForm();

    expect(logic.state.submitted).toEqual(true);

    logic.changeNote("Another note");

    expect(logic.state.submitted).toEqual(false);
  });

  it("should clear the form when the person cancels", async () => {
    const { logic } = await setupTest();
    logic.changeContactName("Ada");
    logic.changeNote("A note");
    logic.submitForm();

    logic.cancelForm();

    expect(logic.state.contactName).toEqual("");
    expect(logic.state.note).toEqual("");
    expect(logic.state.submitted).toEqual(false);
  });
});
