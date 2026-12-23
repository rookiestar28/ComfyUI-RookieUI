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


def model_chains(workflow: dict[str, dict]) -> list[list[str]]:
    """For every sampler, list the nodes its ``model`` input passes through, nearest first.

    Samplers keep the order in which the graph was built: the page's first, then one for each ADetailer unit.
    A LoRA loader is listed with its file and model strength.
    """

    chains: list[list[str]] = []
    for node in workflow.values():
        if "latent_image" not in node["inputs"]:
            continue
        chain: list[str] = []
        link = node["inputs"]["model"]
        while link is not None:
            source = workflow[link[0]]
            inputs = source["inputs"]
            step = source["class_type"]
            for key in ("lora_name", "ckpt_name", "unet_name"):
                if key in inputs:
                    step = f"{step} {inputs[key]}"
            if "lora_name" in inputs:
                step = f"{step} {inputs['strength_model']}"
            chain.append(step)
            link = inputs.get("model")
        chains.append(chain)
    return chains
