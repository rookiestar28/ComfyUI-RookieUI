from __future__ import annotations


def clip_chains(workflow: dict[str, dict]) -> list[list[str]]:
    """For every prompt encoder, list the nodes its ``clip`` input passes through, nearest first.

    Encoders keep the order in which the graph was built: the page's pair, then each ADetailer unit's pair.
    """

    chains: list[list[str]] = []
    for node in workflow.values():
        if "CLIPTextEncode" not in node["class_type"]:
            continue
        chain: list[str] = []
        link = node["inputs"]["clip"]
        while link is not None:
            node_id, slot = link
            source = workflow[node_id]
            step = f"{source['class_type']}[{slot}]"
            if source["class_type"] == "CLIPSetLastLayer":
                step = f"{step} {source['inputs']['stop_at_clip_layer']}"
            elif source["class_type"] == "LoraLoader":
                step = f"{step} {source['inputs']['lora_name']}"
            elif source["class_type"] == "CheckpointLoaderSimple":
                step = f"{step} {source['inputs']['ckpt_name']}"
            chain.append(step)
            link = source["inputs"].get("clip")
        chains.append(chain)
    return chains
