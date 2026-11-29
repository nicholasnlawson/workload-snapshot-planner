import { IInputs, IOutputs } from "./generated/ManifestTypes";
import {
    mountPcfPlanner,
    type PcfPlannerApi as PlannerApi,
} from "../../../src/hosts/pcf/planner";

// Pharmacy Workload Snapshot Planner code component. The planner itself is
// the page in src/ui, started by src/hosts/pcf/planner.ts; this class passes
// the shared snapshots and lists in from the host app, and passes
// save requests back out through the saveRequest output (handled by the
// control's OnChange in the app).
export class WorkloadSnapshotPlanner implements ComponentFramework.StandardControl<IInputs, IOutputs> {
    private root: HTMLDivElement;
    private api: PlannerApi;
    private notifyOutputChanged: () => void;
    private saveRequest = "";
    private last: Record<string, string> = {};

    public init(
        context: ComponentFramework.Context<IInputs>,
        notifyOutputChanged: () => void,
        state: ComponentFramework.Dictionary,
        container: HTMLDivElement
    ): void {
        this.notifyOutputChanged = notifyOutputChanged;
        this.root = document.createElement("div");
        this.root.className = "wp-live";
        container.appendChild(this.root);
        this.api = mountPcfPlanner(this.root, {
            requestSave: (json: string) => {
                this.saveRequest = json;
                this.notifyOutputChanged();
            },
        });
        this.updateView(context);
    }

    // Only passes on inputs that have changed, so the reports aren't re-read
    // every time the app redraws
    private changed(name: string, value: string | null | undefined): string | null {
        const v = value ?? "";
        if (this.last[name] === v) return null;
        this.last[name] = v;
        return v;
    }

    public updateView(context: ComponentFramework.Context<IInputs>): void {
        const p = context.parameters;
        const user = this.changed("user", p.userName.raw);
        if (user !== null) this.api.setUser(user);
        const config = this.changed("config", p.configData.raw);
        if (config !== null) this.api.setConfig(config);
        const reports = this.changed("reports", p.reportsData.raw);
        if (reports !== null) this.api.setReports(reports);
        const status = this.changed("status", p.saveStatus.raw);
        if (status !== null) this.api.setSaveStatus(status);
    }

    public getOutputs(): IOutputs {
        return { saveRequest: this.saveRequest };
    }

    public destroy(): void {
        this.api.destroy();
        this.root.remove();
    }
}
