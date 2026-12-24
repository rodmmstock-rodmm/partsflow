import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App";
import { AuthProvider } from "./auth";
import { FeedbackProvider } from "./feedback";
import { OptionsProvider } from "./optionsContext";
import ProductionApprovedUi from "./ProductionApprovedUi";
import { installOrderSelectedExcelExport } from "./orderSelectedExcelExport";
import { installOrderDetailEnhancer } from "./orderDetailEnhancer";
import { installDrawingPathEnhancer } from "./drawingPathEnhancer";
import "./styles.css";
import "./searchable-select.css";
import "./order-focus-v8.css";
import "./order-v9.css";
import "./order-v9-refine.css";
import "./production-approved-theme.css";
import "./production-order-step-theme.css";
import "./production-theme-final.css";
import "./order-v10.css";
import "./minimal-theme.css";
import "./partsflow-natural-theme.css";
import "./partsflow-preview-current-theme.css";
import "./modernize-inspired-theme.css";
import "./corbel-design-system.css";
import "./corbel-overview.css";
import "./corbel-faithful-rebuild.css";

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <BrowserRouter>
      <ProductionApprovedUi />
      <FeedbackProvider>
        <AuthProvider>
          <OptionsProvider>
            <App />
          </OptionsProvider>
        </AuthProvider>
      </FeedbackProvider>
    </BrowserRouter>
  </React.StrictMode>
);

installOrderSelectedExcelExport();
installOrderDetailEnhancer();
installDrawingPathEnhancer();
