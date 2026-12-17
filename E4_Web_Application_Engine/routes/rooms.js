const express = require("express");
const E2 = require("../../E2_Database_Engine");
const { authorize } = require("../middleware/auth");
const { idParam, listOptions, pick } = require("../helpers");

const router = express.Router();
const FIELDS = ["room_name", "location", "capacity", "room_type", "status"];

router.use(authorize("Admin", "PlacementOfficer"));

router.get("/", async (req, res) => res.json(await E2.rooms.list(listOptions(req, ["status", "room_type"]))));
router.get("/:id", async (req, res) => res.json(await E2.rooms.getById(idParam(req))));
router.post("/", async (req, res) => res.status(201).json(await E2.rooms.create(pick(req.body, FIELDS))));
router.put("/:id", async (req, res) => res.json(await E2.rooms.update(idParam(req), pick(req.body, FIELDS))));
router.delete("/:id", async (req, res) => res.json(await E2.rooms.remove(idParam(req))));

module.exports = router;
