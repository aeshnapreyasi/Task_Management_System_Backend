const {
  getDashboardAnalytics,
} = require("../services/dashboardAnalyticsService");

async function getDashboardAnalyticsController(req, res) {
  try {
    const analytics = await getDashboardAnalytics(req.userId, req.userRole);

    return res.status(200).json({
      success: true,
      source: analytics.source,
      analytics: analytics.data,
    });
  } catch (error) {
    console.error("Dashboard analytics error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch dashboard analytics",
    });
  }
}

module.exports = { getDashboardAnalyticsController };
